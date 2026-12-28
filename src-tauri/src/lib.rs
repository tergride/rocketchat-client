#[cfg(desktop)]
mod desktop;
#[cfg(target_os = "android")]
mod device;
#[cfg(windows)]
#[path = "windows_notices.rs"]
mod device;
mod downloads;
mod net;
#[cfg(desktop)]
mod session;
mod updates;
mod uploads;
mod vault;

fn client_url(url: &tauri::Url, dev: Option<&tauri::Url>) -> bool {
    if !url.username().is_empty() || url.password().is_some() {
        return false;
    }
    if let Some(origin) = dev {
        if origin.origin() == url.origin() {
            return true;
        }
    }
    url.port().is_none()
        && matches!(
            (url.scheme(), url.host_str()),
            ("tauri", Some("localhost")) | ("http" | "https", Some("tauri.localhost"))
        )
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    use tauri::Manager;
    let navigation = tauri::plugin::Builder::<tauri::Wry>::new("navigation")
        .on_navigation(|view, url| {
            let dev = if tauri::is_dev() {
                view.config().build.dev_url.as_ref()
            } else {
                None
            };
            client_url(url, dev)
        })
        .build();
    let app = tauri::Builder::default();
    #[cfg(desktop)]
    let app = app
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_single_instance::init(|app, _, _| {
            desktop::show(app)
        }))
        .manage(desktop::TrayState::default())
        .on_window_event(desktop::handle_window);
    let app = app
        .plugin(navigation)
        .manage(net::Network::new().expect("HTTP client unavailable"))
        .manage(uploads::Uploads::default());
    #[cfg(target_os = "android")]
    let app = app.plugin(tauri_plugin_rc_device::init());
    #[cfg(windows)]
    let app = app.manage(device::Listener::default());
    app.invoke_handler(tauri::generate_handler![
        updates::check_update,
        #[cfg(desktop)]
        updates::install_update,
        net::api_request,
        net::asset_request,
        downloads::save_asset,
        uploads::upload_start,
        uploads::upload_chunk,
        uploads::upload_end,
        vault::vault_read,
        vault::vault_write,
        #[cfg(desktop)]
        desktop::tray_available,
        #[cfg(desktop)]
        desktop::configure_tray,
        #[cfg(desktop)]
        session::session_locked,
        #[cfg(target_os = "android")]
        device::device_status,
        #[cfg(target_os = "android")]
        device::device_background,
        #[cfg(any(windows, target_os = "android"))]
        device::device_notify,
        #[cfg(any(windows, target_os = "android"))]
        device::device_clear_notices,
        #[cfg(any(windows, target_os = "android"))]
        device::device_watch_notices
    ])
    .plugin(tauri_plugin_dialog::init())
    .plugin(tauri_plugin_fs::init())
    .plugin(tauri_plugin_notification::init())
    .plugin(tauri_plugin_opener::init())
    .plugin(tauri_plugin_websocket::init())
    .build(tauri::generate_context!())
    .expect("client could not start")
    .run(|_app, _event| {
        #[cfg(target_os = "macos")]
        if let tauri::RunEvent::Reopen { .. } = _event {
            desktop::show(_app);
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn navigation_stays_in_the_app_or_its_exact_development_origin() {
        let test = |s: &str| client_url(&tauri::Url::parse(s).unwrap(), None);
        assert!(test("tauri://localhost/"));
        assert!(test("https://tauri.localhost/"));
        assert!(test("http://tauri.localhost/index.html"));
        assert!(!test("https://tauri.localhost.example.invalid/"));
        assert!(!test("https://person@tauri.localhost/"));
        assert!(!test("https://work.example.invalid/"));
        assert!(!test("file:///example"));
        let dev = tauri::Url::parse("http://127.0.0.1:1420/").unwrap();
        assert!(!client_url(&dev, None));
        assert!(client_url(&dev, Some(&dev)));
        assert!(!client_url(
            &tauri::Url::parse("http://127.0.0.1:1421/").unwrap(),
            Some(&dev)
        ));
    }
}
