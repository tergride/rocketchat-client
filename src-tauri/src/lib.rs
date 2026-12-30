#[cfg(desktop)]
mod desktop;
#[cfg(target_os = "android")]
mod device;
#[cfg(target_os = "linux")]
#[path = "linux_notices.rs"]
mod device;
#[cfg(windows)]
#[path = "windows_notices.rs"]
mod device;
#[cfg(target_os = "macos")]
#[path = "macos_notices/mod.rs"]
mod device;
mod downloads;
#[cfg(any(windows, target_os = "linux"))]
mod graphics;
#[cfg(all(test, not(target_os = "macos")))]
#[path = "macos_notices/identity.rs"]
mod mac_notice_ids;
mod net;
#[cfg(desktop)]
mod session;
#[cfg(desktop)]
mod sign_in;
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
            #[cfg(desktop)]
            if sign_in::is_window(view.label()) {
                return !client_url(url, dev) && sign_in::external(url);
            }
            client_url(url, dev)
        })
        .build();
    let context = tauri::generate_context!();
    #[cfg(windows)]
    let context = {
        let mut context = context;
        // The main WebView needs the saved rendering preference before creation.
        for window in &mut context.config_mut().app.windows {
            if window.label == "main" {
                window.create = false;
            }
        }
        context
    };
    let app = tauri::Builder::default();
    #[cfg(any(windows, target_os = "linux"))]
    let app = app.setup(graphics::setup);
    #[cfg(target_os = "macos")]
    let app = app.manage(device::Listener::default()).setup(device::setup);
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
        .manage(downloads::AssetRequests::default())
        .manage(uploads::Uploads::default());
    #[cfg(target_os = "android")]
    let app = app.plugin(tauri_plugin_rc_device::init());
    #[cfg(any(windows, target_os = "linux"))]
    let app = app.manage(device::Listener::default());
    app.invoke_handler(tauri::generate_handler![
        #[cfg(any(windows, target_os = "linux"))]
        graphics::hardware_acceleration,
        updates::check_update,
        #[cfg(desktop)]
        updates::install_update,
        net::api_request,
        downloads::asset_request,
        downloads::cancel_asset_request,
        downloads::save_asset,
        uploads::upload_start,
        uploads::upload_chunk,
        uploads::upload_end,
        vault::vault_read,
        vault::vault_write,
        #[cfg(target_os = "android")]
        device::device_records,
        #[cfg(desktop)]
        sign_in::open_login_window,
        #[cfg(desktop)]
        sign_in::close_login_window,
        #[cfg(desktop)]
        desktop::tray_available,
        #[cfg(desktop)]
        desktop::configure_tray,
        #[cfg(desktop)]
        desktop::quit_app,
        #[cfg(desktop)]
        session::session_locked,
        #[cfg(target_os = "android")]
        device::device_status,
        #[cfg(target_os = "android")]
        device::device_background,
        #[cfg(target_os = "android")]
        device::device_video_fullscreen,
        #[cfg(target_os = "macos")]
        device::device_notice_permission,
        #[cfg(any(desktop, target_os = "android"))]
        device::device_notify,
        #[cfg(any(desktop, target_os = "android"))]
        device::device_clear_notices,
        #[cfg(any(desktop, target_os = "android"))]
        device::device_watch_notices
    ])
    .plugin(tauri_plugin_dialog::init())
    .plugin(tauri_plugin_fs::init())
    .plugin(tauri_plugin_notification::init())
    .plugin(tauri_plugin_opener::init())
    .plugin(tauri_plugin_websocket::init())
    .build(context)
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
