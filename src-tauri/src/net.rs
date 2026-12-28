use reqwest::{Client, Method, RequestBuilder, Response, Url};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::time::Duration;

pub struct Network {
    pub client: Client,
}

impl Network {
    pub fn new() -> Result<Self, reqwest::Error> {
        let client = Client::builder()
            .user_agent(concat!("RocketChatClient/", env!("CARGO_PKG_VERSION")))
            .redirect(reqwest::redirect::Policy::none())
            // Only the outbox may retry a write, after checking the original message ID.
            .retry(reqwest::retry::never())
            .connect_timeout(Duration::from_secs(12))
            .read_timeout(Duration::from_secs(45))
            .build()?;
        Ok(Self { client })
    }
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Auth {
    user_id: String,
    token: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Call {
    pub server: String,
    pub path: String,
    pub auth: Option<Auth>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Reply {
    pub status: u16,
    pub date: Option<String>,
    pub retry_after: Option<String>,
    pub rate_limit_reset: Option<String>,
    pub data: Option<Value>,
}

pub type Failure = &'static str;

fn loopback(url: &Url) -> bool {
    matches!(url.host_str(), Some("localhost" | "127.0.0.1" | "[::1]"))
}

fn base_url(value: &str) -> Result<Url, Failure> {
    let url = Url::parse(value).map_err(|_| "invalid-server")?;
    if !(url.scheme() == "https" || url.scheme() == "http" && loopback(&url))
        || url.host().is_none()
        || !url.username().is_empty()
        || url.password().is_some()
        || url.query().is_some()
        || url.fragment().is_some()
        || value.contains('\\')
    {
        return Err("invalid-server");
    }
    Ok(url)
}

fn destination(call: &Call, asset: bool) -> Result<Url, Failure> {
    let base = base_url(&call.server)?;
    let path = call.path.split('?').next().unwrap_or_default();
    let allowed = if asset {
        [
            "/avatar/",
            "/file-upload/",
            "/ufs/",
            "/api/v1/rooms.media/",
            "/emoji-custom/",
        ]
        .iter()
        .any(|prefix| path.starts_with(prefix))
    } else {
        path == "/api/info" || path.starts_with("/api/v1/")
    };
    if !allowed
        || path.contains('\\')
        || path.contains("//")
        || call.path.contains('#')
        || path.split('/').any(|p| matches!(p, "." | ".."))
        || ["%2f", "%5c", "%2e%2e", ".%2e", "%2e."]
            .iter()
            .any(|p| path.to_ascii_lowercase().contains(p))
    {
        return Err("invalid-path");
    }
    // Preserve the administrator's reverse-proxy prefix even for root-relative file paths.
    let prefix = base.as_str().trim_end_matches('/');
    let url = Url::parse(&format!("{}{}", prefix, call.path)).map_err(|_| "invalid-path")?;
    if url.origin() != base.origin() || !url.as_str().starts_with(prefix) {
        return Err("invalid-path");
    }
    Ok(url)
}

pub fn request(
    net: &Network,
    call: &Call,
    method: Method,
    asset: bool,
) -> Result<RequestBuilder, Failure> {
    let url = destination(call, asset)?;
    let mut builder = net.client.request(method, url);
    if let Some(auth) = &call.auth {
        let mut token =
            reqwest::header::HeaderValue::try_from(&auth.token).map_err(|_| "invalid-token")?;
        token.set_sensitive(true);
        builder = builder
            .header("X-User-Id", &auth.user_id)
            .header("X-Auth-Token", token);
    }
    Ok(builder)
}

pub fn request_error(err: reqwest::Error) -> Failure {
    if err.is_timeout() {
        "timeout"
    } else if err.is_connect() {
        "connect"
    } else {
        "transport"
    }
}

pub async fn read_reply(mut response: Response) -> Result<Reply, Failure> {
    const MAX_JSON: usize = 32 * 1024 * 1024;
    if response.status().is_redirection() {
        return Err("redirect");
    }
    let header = |name: &str| {
        response
            .headers()
            .get(name)
            .and_then(|v| v.to_str().ok())
            .map(str::to_owned)
    };
    let retry_after = header("retry-after");
    let rate_limit_reset = header("x-ratelimit-reset");
    let status = response.status().as_u16();
    let date = header("date");
    let mut buf = Vec::new();
    while let Some(chunk) = response.chunk().await.map_err(request_error)? {
        if buf.len() + chunk.len() > MAX_JSON {
            return Err("response-too-large");
        }
        buf.extend_from_slice(&chunk);
    }
    let data = serde_json::from_slice::<Value>(&buf).ok();
    Ok(Reply {
        status,
        date,
        retry_after,
        rate_limit_reset,
        data,
    })
}

#[tauri::command]
pub async fn api_request(
    net: tauri::State<'_, Network>,
    call: Call,
    method: String,
    body: Option<Value>,
    two_factor: Option<TwoFactor>,
) -> Result<Reply, Failure> {
    let method = match method.as_str() {
        "GET" => Method::GET,
        "POST" => Method::POST,
        "DELETE" => Method::DELETE,
        _ => return Err("invalid-method"),
    };
    let mut req = request(&net, &call, method, false)?
        .timeout(Duration::from_secs(35))
        .header("Accept", "application/json");
    if let Some(data) = body {
        req = req.json(&data);
    }
    if let Some(challenge) = two_factor {
        req = req
            .header("x-2fa-code", challenge.code)
            .header("x-2fa-method", challenge.method);
    }
    read_reply(req.send().await.map_err(request_error)?).await
}

#[derive(Deserialize)]
pub struct TwoFactor {
    method: String,
    code: String,
}

pub async fn asset_response(net: &Network, call: &Call, limit: u64) -> Result<Response, Failure> {
    let res = request(net, call, Method::GET, true)?
        .send()
        .await
        .map_err(request_error)?;
    if !res.status().is_success() {
        return Err(match res.status().as_u16() {
            301..=399 => "redirect",
            401 | 403 => "denied",
            404 => "not-found",
            _ => "file-error",
        });
    }
    if res.content_length().is_some_and(|size| size > limit) {
        return Err("file-too-large");
    }
    Ok(res)
}

#[tauri::command]
pub async fn asset_request(
    net: tauri::State<'_, Network>,
    call: Call,
    limit: u64,
    chunks: tauri::ipc::Channel<tauri::ipc::Response>,
) -> Result<String, Failure> {
    let mut res = asset_response(&net, &call, limit).await?;
    let mime = res
        .headers()
        .get("content-type")
        .and_then(|v| v.to_str().ok())
        .unwrap_or("application/octet-stream")
        .to_owned();
    let mut size = 0u64;
    while let Some(data) = res.chunk().await.map_err(request_error)? {
        size += data.len() as u64;
        if size > limit {
            return Err("file-too-large");
        }
        chunks
            .send(tauri::ipc::Response::new(data.to_vec()))
            .map_err(|_| "cancelled")?;
    }
    // IPC can deliver the command result before the last binary frame.
    chunks
        .send(tauri::ipc::Response::new(Vec::<u8>::new()))
        .map_err(|_| "cancelled")?;
    Ok(mime)
}

#[cfg(test)]
mod tests {
    use super::*;
    fn resolve(server: &str, path: &str, asset: bool) -> Result<Url, Failure> {
        destination(
            &Call {
                server: server.into(),
                path: path.into(),
                auth: None,
            },
            asset,
        )
    }
    #[test]
    fn keeps_base_path_and_never_switches_authority() {
        let server = "https://example.org/team/";
        assert_eq!(
            resolve(server, "/api/v1/me", false).unwrap().as_str(),
            "https://example.org/team/api/v1/me"
        );
        assert!(resolve(server, "/file-upload/abc/name.jpeg?token=a", true).is_ok());
        for path in [
            "https://other.invalid/",
            "//other.invalid/",
            "/api/v1/../../outside",
            "/api/v1/../me",
            "/api/v1/%2e%2e/private",
            "/api/v1/abc#no",
        ] {
            assert!(resolve(server, path, false).is_err());
        }
    }
    #[test]
    fn rejects_credentials_and_cleartext_outside_loopback() {
        for base in [
            "file:///etc",
            "http://example.org",
            "https://john@example.org",
            "http://localhost.example.org",
            "https://host.invalid?x=3",
        ] {
            assert!(base_url(base).is_err());
        }
        assert!(base_url("http://127.0.0.1:3110").is_ok());
    }
}
