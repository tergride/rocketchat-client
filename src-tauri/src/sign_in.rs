use crate::net::{base_url, Failure};
use serde::{Deserialize, Serialize};
use std::sync::{
    atomic::{AtomicBool, Ordering},
    Arc, Mutex,
};
use std::time::Duration;
use tauri::{
    webview::{NewWindowResponse, PageLoadEvent},
    AppHandle, Manager, Url, WebviewUrl, WebviewWindowBuilder, WindowEvent,
};
use tokio::sync::oneshot;

#[derive(Deserialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum Provider {
    Oauth { service: String },
    Cas { url: String, credential: String },
}

#[derive(Debug, Serialize, PartialEq)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum Handoff {
    Code {
        code: String,
    },
    Resume {
        token: String,
        #[serde(rename = "userId")]
        user_id: String,
    },
    Cas {
        credential: String,
    },
}

type Reply = Result<Handoff, Failure>;
type Pending = Arc<Mutex<Option<oneshot::Sender<Reply>>>>;

fn finish(pending: &Pending, value: Reply) {
    if let Ok(mut tx) = pending.lock() {
        if let Some(tx) = tx.take() {
            let _ = tx.send(value);
        }
    }
}

fn flow_id(id: &str) -> bool {
    id.len() == 32 && id.bytes().all(|c| c.is_ascii_hexdigit())
}

fn label(id: &str) -> Result<String, Failure> {
    if !flow_id(id) {
        return Err("invalid-flow");
    }
    Ok(format!("login-{id}"))
}

pub fn is_window(name: &str) -> bool {
    name.strip_prefix("login-")
        .is_some_and(|id| label(id).is_ok())
}

pub fn external(url: &Url) -> bool {
    url.username().is_empty()
        && url.password().is_none()
        && !matches!(
            url.host_str(),
            None | Some("tauri.localhost" | "ipc.localhost")
        )
        && (url.scheme() == "https"
            || url.scheme() == "http"
                && matches!(url.host_str(), Some("localhost" | "127.0.0.1" | "[::1]")))
}

fn relative<'a>(base: &Url, url: &'a Url) -> Option<&'a str> {
    if !external(url) || url.origin() != base.origin() {
        return None;
    }
    let path = url.path().strip_prefix(base.path().trim_end_matches('/'))?;
    if path.is_empty() {
        return Some("");
    }
    path.strip_prefix('/')
}

fn field(url: &Url, name: &str) -> Option<String> {
    let mut values = url
        .query_pairs()
        .filter_map(|(key, value)| (key == name).then_some(value));
    let value = values.next()?;
    if value.is_empty()
        || value.len() > 4096
        || values.next().is_some()
        || value.chars().any(|c| c.is_control() || c.is_whitespace())
    {
        return None;
    }
    Some(value.into_owned())
}

fn credential(value: &str) -> bool {
    !value.is_empty()
        && value.len() <= 512
        && value
            .bytes()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, b'_' | b'-'))
}

fn handoff(base: &Url, url: &Url, from_server: bool) -> Option<Handoff> {
    if url.fragment().is_some() {
        return None;
    }
    let deep = url.scheme() == "rocketchat";
    if deep {
        if !from_server
            || url.host_str() != Some("auth")
            || url.port().is_some()
            || !url.username().is_empty()
            || url.password().is_some()
            || !matches!(url.path(), "" | "/")
        {
            return None;
        }
        let host = base_url(&field(url, "host")?).ok()?;
        if host.origin() != base.origin() || host.path() != "/" {
            return None;
        }
        if field(url, "type").as_deref() == Some("saml") {
            return None;
        }
    } else {
        let path = relative(base, url)?.trim_end_matches('/');
        if field(url, "loginClient").as_deref() != Some("desktop") {
            return None;
        }
        if path != "home" {
            return None;
        }
        if let Some(code) = field(url, "loginCode") {
            return (code.len() == 64 && code.bytes().all(|b| b.is_ascii_hexdigit()))
                .then_some(Handoff::Code { code });
        }
    }
    let token = field(url, if deep { "token" } else { "resumeToken" })?;
    let user_id = field(url, "userId")?;
    if !credential(&user_id) || !credential(&token) {
        return None;
    }
    Some(Handoff::Resume { token, user_id })
}

fn login_destination(
    base: &Url,
    provider: Option<Provider>,
    dev: Option<&Url>,
) -> Result<(Url, Option<String>), Failure> {
    let path = match provider {
        Some(Provider::Cas { url, credential }) => {
            let mut start = Url::parse(&url).map_err(|_| "invalid-server")?;
            if !external(&start)
                || crate::client_url(&start, dev)
                || (start.scheme() != "https" && start.origin() != base.origin())
                || start.fragment().is_some()
                || start
                    .query_pairs()
                    .any(|(name, _)| name.eq_ignore_ascii_case("service"))
                || !flow_id(&credential)
            {
                return Err("invalid-flow");
            }
            let service = format!("{}/_cas/{credential}", base.as_str().trim_end_matches('/'));
            start.query_pairs_mut().append_pair("service", &service);
            return Ok((start, Some(credential)));
        }
        Some(Provider::Oauth { service }) if credential(&service) && service.len() <= 80 => {
            format!("oauth/{service}")
        }
        Some(_) => return Err("invalid-flow"),
        None => "login".to_owned(),
    };
    let start = Url::parse(&format!(
        "{}/{path}?loginClient=desktop",
        base.as_str().trim_end_matches('/')
    ))
    .map_err(|_| "invalid-server")?;
    Ok((start, None))
}

// Iframe sign-in can replace the login URL with /home through the SPA router.
// Ask the workspace for its normal desktop handoff once, without reading web session data.
fn desktop_return(base: &Url, mut current: Url) -> Option<Url> {
    if relative(base, &current)?.trim_end_matches('/') != "home"
        || current.query().is_some()
        || current.fragment().is_some()
    {
        return None;
    }
    current
        .query_pairs_mut()
        .append_pair("loginClient", "desktop");
    Some(current)
}

fn cas_callback(base: &Url, url: &Url, expected: &str) -> bool {
    relative(base, url).and_then(|path| path.strip_prefix("_cas/")) == Some(expected)
        && url.fragment().is_none()
        && field(url, "ticket").is_some()
}

#[tauri::command]
pub async fn open_login_window(
    app: AppHandle,
    server: String,
    id: String,
    provider: Option<Provider>,
) -> Reply {
    let name = label(&id)?;
    let base = base_url(&server)?;
    let dev = if tauri::is_dev() {
        app.config().build.dev_url.as_ref()
    } else {
        None
    };
    if crate::client_url(&base, dev) || !external(&base) {
        return Err("invalid-server");
    }
    if app.webview_windows().keys().any(|name| is_window(name)) {
        return Err("login-busy");
    }
    let interactive = provider.is_none();
    let (start, cas) = login_destination(&base, provider, dev)?;
    let cas_only = cas.is_some();
    let (sender, receiver) = oneshot::channel();
    let pending = Arc::new(Mutex::new(Some(sender)));
    let completed = pending.clone();
    let callback = pending.clone();
    let return_base = base.clone();
    let workspace = base.clone();
    let trusted = Arc::new(AtomicBool::new(false));
    let loaded = trusted.clone();
    let popup = WebviewWindowBuilder::new(&app, &name, WebviewUrl::External(start))
        .title(base.origin().ascii_serialization())
        .inner_size(540.0, 740.0)
        .min_inner_size(340.0, 440.0)
        .center()
        .incognito(true)
        .devtools(false)
        .disable_drag_drop_handler()
        .on_download(|_, _| false)
        .on_new_window(|_, _| NewWindowResponse::Deny)
        .on_page_load(move |view, event| {
            let url = event.url();
            // The workspace consumes the CAS ticket before serving its window-close page.
            if let Some(expected) = &cas {
                if event.event() == PageLoadEvent::Finished
                    && cas_callback(&workspace, url, expected)
                {
                    finish(
                        &completed,
                        Ok(Handoff::Cas {
                            credential: expected.clone(),
                        }),
                    );
                }
            }
            loaded.store(relative(&workspace, url).is_some(), Ordering::Release);
            if external(url) {
                let _ = view.set_title(&url.origin().ascii_serialization());
            }
        })
        .on_navigation(move |url| {
            if !cas_only {
                if let Some(value) = handoff(&base, url, trusted.load(Ordering::Acquire)) {
                    finish(&callback, Ok(value));
                    return false;
                }
            }
            if !external(url) {
                return false;
            }
            if url.origin() != base.origin() {
                trusted.store(false, Ordering::Release);
                return url.scheme() == "https";
            }
            true
        })
        .build()
        .map_err(|_| "login-window")?;
    popup.on_window_event(move |event| {
        if matches!(
            event,
            WindowEvent::Destroyed | WindowEvent::CloseRequested { .. }
        ) {
            finish(&pending, Err("cancel"));
        }
    });
    let mut receiver = receiver;
    let wait = async {
        if interactive {
            loop {
                tokio::select! {
                    result = &mut receiver => return result,
                    _ = tokio::time::sleep(Duration::from_millis(500)) => {
                        if let Some(url) = popup.url().ok().and_then(|u| desktop_return(&return_base, u)) {
                            let _ = popup.navigate(url);
                            break;
                        }
                    }
                }
            }
        }
        receiver.await
    };
    let outcome = tokio::time::timeout(Duration::from_secs(300), wait).await;
    let _ = popup.destroy();
    outcome
        .map_err(|_| "login-timeout")?
        .map_err(|_| "cancel")?
}

#[tauri::command]
pub async fn close_login_window(app: AppHandle, id: String) -> Result<(), Failure> {
    if let Some(window) = app.get_webview_window(&label(&id)?) {
        window.destroy().map_err(|_| "login-window")?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_a_flow_window_can_capture_its_workspace_callback() {
        let base = Url::parse("https://chat.example.org/prefix").unwrap();
        let code = "7".repeat(64);
        let result = |s: &str| handoff(&base, &Url::parse(s).unwrap(), false);
        let url = format!("{base}/home?loginClient=desktop&loginCode={code}");
        assert_eq!(result(&url), Some(Handoff::Code { code }));
        assert!(result(&url.replace("/prefix/", "/prefix2/")).is_none());
        assert!(result(&url.replace("chat.", "other.")).is_none());
        assert!(result(&url.replace("desktop", "web")).is_none());
        assert!(result(&format!("{url}&loginCode=other")).is_none());
        assert!(!is_window("main"));
        assert!(!is_window("login-main"));
        assert!(!external(&Url::parse("https://tauri.localhost/").unwrap()));
        assert!(!external(&Url::parse("file:///home").unwrap()));
        assert!(!external(
            &Url::parse("http://insecure.example.org/").unwrap()
        ));
    }

    #[test]
    fn cas_returns_only_after_loading_the_matching_workspace_service() {
        let base = Url::parse("https://chat.example.org/team").unwrap();
        let credential = "a".repeat(32);
        let start = |url: &str| {
            login_destination(
                &base,
                Some(Provider::Cas {
                    url: url.into(),
                    credential: credential.clone(),
                }),
                None,
            )
        };
        let (login, returned) = start("https://auth.example.org/login?locale=en").unwrap();
        assert_eq!(field(&login, "locale").as_deref(), Some("en"));
        let target = field(&login, "service").unwrap();
        assert_eq!(target, format!("{base}/_cas/{credential}"));
        assert_eq!(returned.as_ref(), Some(&credential));
        let accepts = |s: &str| cas_callback(&base, &Url::parse(s).unwrap(), &credential);
        let callback = format!("{target}?ticket=temporary");
        assert!(accepts(&callback));
        assert!(!accepts(&target));
        assert!(!accepts(&format!("{callback}&ticket=other")));
        assert!(!accepts(&callback.replace("/team/", "/other/")));
        assert!(!accepts(&callback.replace("chat.", "auth.")));
        assert!(!accepts(&callback.replace(&credential, "unrelated")));
        assert!(start("http://auth.example.org/login").is_err());
        assert!(start("https://auth.example.org/login?service=other").is_err());
        assert!(start("http://127.0.0.1:8080/").is_err());
    }

    #[test]
    fn only_a_plain_workspace_home_can_resume_interactive_sign_in() {
        let base = Url::parse("https://chat.example.org/prefix").unwrap();
        let resume = |s: &str| desktop_return(&base, Url::parse(s).unwrap());
        let target = resume("https://chat.example.org/prefix/home").unwrap();
        assert_eq!(target.query(), Some("loginClient=desktop"));
        assert!(resume(target.as_str()).is_none());
        assert!(resume("https://other.example.org/prefix/home").is_none());
        assert!(resume("https://chat.example.org/home").is_none());
        assert!(resume("https://chat.example.org/prefix/home#invite").is_none());
        assert!(resume("https://chat.example.org/prefix/home?code=example").is_none());
    }

    #[test]
    fn custom_url_requires_a_trusted_page_and_matching_origin() {
        let base = Url::parse("https://chat.example.org/").unwrap();
        let url = Url::parse(
            "rocketchat://auth?host=https://chat.example.org&token=temporary&userId=one",
        )
        .unwrap();
        assert!(handoff(&base, &url, false).is_none());
        assert!(handoff(&base, &url, true).is_some());
        assert!(handoff(
            &Url::parse("https://other.example.org/").unwrap(),
            &url,
            true
        )
        .is_none());
        let saml = Url::parse("rocketchat://auth?type=saml&host=https%3A%2F%2Fchat.example.org&credentialToken=id-xyz").unwrap();
        assert!(handoff(&base, &saml, true).is_none());
    }
}
