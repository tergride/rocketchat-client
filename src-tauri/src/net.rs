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
    pub rate_limit_remaining: Option<String>,
    pub data: Option<Value>,
}

pub type Failure = &'static str;

fn loopback(url: &Url) -> bool {
    matches!(url.host_str(), Some("localhost" | "127.0.0.1" | "[::1]"))
}

pub(crate) fn base_url(value: &str) -> Result<Url, Failure> {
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

fn resource_id(id: &str) -> bool {
    (1..=128).contains(&id.len())
        && id
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'_' | b'-'))
}

fn app_id(id: &str) -> bool {
    resource_id(id)
        && !matches!(
            id,
            "installed"
                | "marketplace"
                | "app-request"
                | "actionButtons"
                | "notify-admins"
                | "categories"
                | "public"
                | "count"
                | "buildExternalUrl"
                | "incompatibleModal"
                | "externalComponents"
                | "languages"
                | "externalComponentEvent"
                | "bundles"
                | "featured-apps"
                | "logs"
                | "private"
                | "status"
                | "upload"
        )
}

fn app_methods(path: &str) -> &'static [&'static str] {
    if path == "/api/apps" {
        return &["POST"];
    }
    let Some(route) = path.strip_prefix("/api/apps/") else {
        return &[];
    };
    match route {
        "installed" | "marketplace" | "app-request" | "actionButtons" | "languages" => &["GET"],
        "notify-admins" | "app-request/markAsSeen" => &["POST"],
        id if app_id(id) => &["POST", "DELETE"],
        _ => match route.split_once('/') {
            Some(("ui.interaction", id)) if resource_id(id) => &["POST"],
            Some((id, "settings")) if app_id(id) => &["GET", "POST"],
            Some((id, "languages" | "apis" | "logs")) if app_id(id) => &["GET"],
            Some((id, "sync" | "status")) if app_id(id) => &["POST"],
            _ => &[],
        },
    }
}

fn marketplace_request(path: &str, body: Option<&Value>) -> bool {
    let path = path.split('?').next().unwrap_or_default();
    let update = path.strip_prefix("/api/apps/").filter(|id| app_id(id));
    if path != "/api/apps" && update.is_none() {
        return true;
    }
    let Some(data) = body.and_then(Value::as_object) else {
        return false;
    };
    let Some(id) = data.get("appId").and_then(Value::as_str) else {
        return false;
    };
    data.len() == 4
        && app_id(id)
        && update.is_none_or(|target| target == id)
        && data.get("marketplace").and_then(Value::as_bool) == Some(true)
        && data.get("permissionsGranted").is_some_and(Value::is_array)
        && data
            .get("version")
            .and_then(Value::as_str)
            .is_some_and(|version| {
                version.len() <= 128 && version.parse::<semver::Version>().is_ok()
            })
}

fn update_allowed(path: &str) -> bool {
    if path == "/api/v1/integrations.update" {
        return true;
    }
    let Some(action) = path.strip_prefix("/api/v1/livechat/") else {
        return false;
    };
    action == "inquiry.setSLA"
        || ["department/", "priorities/", "sla/"]
            .iter()
            .any(|prefix| action.strip_prefix(prefix).is_some_and(resource_id))
}

fn workspace_image(path: &str) -> bool {
    if path == "/favicon.ico" {
        return true;
    }
    let Some((base, extension)) = path.rsplit_once('.') else {
        return false;
    };
    let (name, logo) = if let Some(name) = base.strip_prefix("/assets/") {
        if !matches!(extension, "png" | "jpg" | "jpeg" | "svg" | "ico") {
            return false;
        }
        (name, false)
    } else if let Some(name) = base.strip_prefix("/images/logo/") {
        if !matches!(extension, "svg" | "png") {
            return false;
        }
        (name, true)
    } else {
        return false;
    };
    !name.is_empty()
        && name.len() <= 96
        && name
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'_' || (logo && b == b'-'))
}

fn destination(call: &Call, asset: bool) -> Result<Url, Failure> {
    let base = base_url(&call.server)?;
    let path = call.path.split('?').next().unwrap_or_default();
    let allowed = if asset {
        [
            "/avatar/",
            "/file-upload/",
            "/video-preview/",
            "/ufs/",
            "/api/v1/rooms.media/",
            "/emoji-custom/",
            "/custom-sounds/",
            "/sounds/",
            "/data-export/",
        ]
        .iter()
        .any(|prefix| path.starts_with(prefix))
            || workspace_image(path)
    } else {
        path == "/api/info" || path.starts_with("/api/v1/") || !app_methods(path).is_empty()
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

fn cookie_component(value: &str) -> String {
    let mut encoded = String::new();
    for byte in value.bytes() {
        if byte.is_ascii_alphanumeric() || b"-_.~".contains(&byte) {
            encoded.push(byte as char);
        } else {
            encoded.push_str(&format!("%{byte:02X}"));
        }
    }
    encoded
}

pub fn request(
    net: &Network,
    call: &Call,
    method: Method,
    asset: bool,
) -> Result<RequestBuilder, Failure> {
    let url = destination(call, asset)?;
    let methods = app_methods(call.path.split('?').next().unwrap_or_default());
    if !methods.is_empty() && (call.auth.is_none() || !methods.contains(&method.as_str())) {
        return Err("invalid-method");
    }
    let mut builder = net.client.request(method, url);
    if let Some(auth) = &call.auth {
        let mut token =
            reqwest::header::HeaderValue::try_from(&auth.token).map_err(|_| "invalid-token")?;
        token.set_sensitive(true);
        builder = builder
            .header("X-User-Id", &auth.user_id)
            .header("X-Auth-Token", token);
        // Protected avatar routes check rc_uid/rc_token instead of the REST headers.
        // Never put them in the URL or in a cookie jar shared across accounts.
        if asset && call.path.starts_with("/avatar/") {
            let value = format!(
                "rc_uid={}; rc_token={}",
                cookie_component(&auth.user_id),
                cookie_component(&auth.token)
            );
            let mut cookie =
                reqwest::header::HeaderValue::try_from(value).map_err(|_| "invalid-token")?;
            cookie.set_sensitive(true);
            builder = builder.header(reqwest::header::COOKIE, cookie);
        }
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
    let rate_limit_remaining = header("x-ratelimit-remaining");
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
        rate_limit_remaining,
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
        "PUT" if update_allowed(&call.path) => Method::PUT,
        _ => return Err("invalid-method"),
    };
    if method == Method::POST && !marketplace_request(&call.path, body.as_ref()) {
        return Err("invalid-app");
    }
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
    fn sends_private_session_cookie_only_for_avatars() {
        let net = Network::new().unwrap();
        for path in [
            "/avatar/uid/test?size=96",
            "/file-upload/abc/name.jpeg",
            "/video-preview/abc/clip.webm",
            "/api/v1/me",
        ] {
            let call = Call {
                server: "https://example.org/team/".into(),
                path: path.into(),
                auth: Some(Auth {
                    user_id: "uid".into(),
                    token: "test; +/=".into(),
                }),
            };
            let req = request(&net, &call, Method::GET, !path.starts_with("/api/v1/"))
                .unwrap()
                .build()
                .unwrap();
            let cookie = req.headers().get(reqwest::header::COOKIE);
            if path.starts_with("/avatar/") {
                assert!(cookie.unwrap().is_sensitive());
                assert_eq!(cookie.unwrap(), "rc_uid=uid; rc_token=test%3B%20%2B%2F%3D");
                assert_eq!(req.url().query(), Some("size=96"));
            } else {
                assert!(cookie.is_none());
            }
        }
    }

    #[test]
    fn updates_only_existing_supported_resources() {
        assert!(update_allowed("/api/v1/integrations.update"));
        assert!(update_allowed("/api/v1/livechat/inquiry.setSLA"));
        assert!(!update_allowed("/api/v1/livechat/inquiry.setSLA/other"));
        for kind in ["department", "priorities", "sla"] {
            assert!(update_allowed(&format!("/api/v1/livechat/{kind}/team_A-2")));
            for tail in ["", "a?b", "a/agents", "../other", "x%2fy", "a.b"] {
                assert!(!update_allowed(&format!("/api/v1/livechat/{kind}/{tail}")));
            }
        }
        assert!(!update_allowed("/api/v1/users.update"));
    }

    #[test]
    fn limits_catalog_requests_to_authenticated_routes_and_methods() {
        let net = Network::new().unwrap();
        let mut call = Call {
            server: "https://example.org/team".into(),
            path: "/api/apps/installed?includeClusterStatus=true".into(),
            auth: None,
        };
        assert!(request(&net, &call, Method::GET, false).is_err());
        call.auth = Some(Auth {
            user_id: "uid".into(),
            token: "test".into(),
        });
        assert!(request(&net, &call, Method::GET, false).is_ok());
        assert!(request(&net, &call, Method::POST, false).is_err());
        call.path = "/api/apps/notify-admins".into();
        assert!(request(&net, &call, Method::POST, false).is_ok());
        assert!(request(&net, &call, Method::GET, false).is_err());
        for path in [
            "public/id/callback",
            "installed/../private",
            "marketplace%2fother",
        ] {
            call.path = format!("/api/apps/{path}");
            assert!(request(&net, &call, Method::GET, false).is_err());
        }
    }

    #[test]
    fn marketplace_operations_do_not_accept_private_packages_or_another_app() {
        let mut data = serde_json::json!({
            "marketplace": true, "appId": "app-one", "version": "1.0.0", "permissionsGranted": []
        });
        assert!(marketplace_request("/api/apps", Some(&data)));
        assert!(marketplace_request("/api/apps/app-one", Some(&data)));
        assert!(!marketplace_request("/api/apps/app-two", Some(&data)));
        assert!(!marketplace_request("/api/apps", None));
        data["url"] = Value::String("https://example.org/package".into());
        assert!(!marketplace_request("/api/apps/app-one", Some(&data)));
        data.as_object_mut().unwrap().remove("url");
        data["marketplace"] = false.into();
        assert!(!marketplace_request("/api/apps", Some(&data)));
        data["marketplace"] = true.into();
        data["version"] = "../other".into();
        assert!(!marketplace_request("/api/apps", Some(&data)));
        assert_eq!(app_methods("/api/apps/app-one/settings"), ["GET", "POST"]);
        assert_eq!(app_methods("/api/apps/actionButtons"), ["GET"]);
        assert_eq!(app_methods("/api/apps/languages"), ["GET"]);
        assert!(app_methods("/api/apps/actionButtons/settings").is_empty());
        assert_eq!(app_methods("/api/apps/app-one/status"), ["POST"]);
        assert_eq!(app_methods("/api/apps/app-one/logs"), ["GET"]);
        assert_eq!(app_methods("/api/apps/app-one"), ["POST", "DELETE"]);
        for suffix in [
            "public/settings",
            "marketplace/status",
            "app/a/settings",
            "upload",
            "app/private",
        ] {
            assert!(app_methods(&format!("/api/apps/{suffix}")).is_empty());
        }
    }

    #[test]
    fn accepts_only_single_app_ids_for_interaction() {
        let server = "https://example.org/chat";
        assert!(resolve(server, "/api/apps/ui.interaction/mention-core", false).is_ok());
        for tail in ["", "a/b", "a.b", "%2f", ".."] {
            let path = format!("/api/apps/ui.interaction/{tail}");
            assert!(resolve(server, &path, false).is_err());
        }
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
            "/assets/background_dark.jpg",
            "/images/logo/favicon-16x16.png",
            "/favicon.ico",
        ] {
            assert!(resolve(server, path, true).is_ok());
            assert!(resolve(server, path, false).is_err());
        }
        for path in [
            "/assets/dir/a.png",
            "/assets/a.html",
            "/assets/a%2fb.svg",
            "/images/logo/../x.png",
            "/images/logo/test.svg.js",
        ] {
            assert!(resolve(server, path, true).is_err());
        }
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
