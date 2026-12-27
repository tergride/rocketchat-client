use std::sync::atomic::{AtomicBool, Ordering};
use tauri::{
    menu::MenuBuilder,
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    AppHandle, Manager, WindowEvent,
};

const ID: &str = "rcclient-tray";

#[derive(Default)]
pub struct TrayState(AtomicBool);

pub fn show(app: &AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.show();
        let _ = window.unminimize();
        let _ = window.set_focus();
    }
}

pub fn handle_window(window: &tauri::Window, event: &WindowEvent) {
    if let WindowEvent::CloseRequested { api, .. } = event {
        if window.label() == "main"
            && window.state::<TrayState>().0.load(Ordering::Acquire)
            && window.hide().is_ok()
        {
            api.prevent_close();
        }
    }
}

#[cfg(target_os = "linux")]
fn has_indicator_host() -> bool {
    use dbus::blocking::{stdintf::org_freedesktop_dbus::Properties, Connection};
    use std::time::Duration;
    let Ok(bus) = Connection::new_session() else {
        return false;
    };
    [
        "org.kde.StatusNotifierWatcher",
        "org.freedesktop.StatusNotifierWatcher",
    ]
    .into_iter()
    .any(|service| {
        let proxy = bus.with_proxy(
            service,
            "/StatusNotifierWatcher",
            Duration::from_millis(450),
        );
        proxy
            .get::<bool>(service, "IsStatusNotifierHostRegistered")
            .unwrap_or(false)
    })
}

#[tauri::command]
pub async fn tray_available() -> bool {
    #[cfg(target_os = "linux")]
    return tauri::async_runtime::spawn_blocking(has_indicator_host)
        .await
        .unwrap_or(false);
    #[cfg(not(target_os = "linux"))]
    true
}

fn build_icon(app: &AppHandle) -> tauri::Result<tauri::tray::TrayIcon> {
    let menu = MenuBuilder::new(app)
        .text("tray-open", "Открыть Rocket.Chat Client")
        .separator()
        .text("tray-quit", "Завершить работу")
        .build()?;
    let mut builder = TrayIconBuilder::with_id(ID)
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(|app, event| match event.id().as_ref() {
            "tray-open" => show(app),
            "tray-quit" => {
                app.state::<TrayState>().0.store(false, Ordering::Release);
                app.exit(0);
            }
            _ => {}
        })
        .on_tray_icon_event(|icon, event| {
            if matches!(
                event,
                TrayIconEvent::Click {
                    button: MouseButton::Left,
                    button_state: MouseButtonState::Up,
                    ..
                }
            ) {
                show(icon.app_handle());
            }
        });
    if let Some(icon) = app.default_window_icon() {
        builder = builder.icon(icon.clone());
    }
    builder.build(app)
}

#[tauri::command]
pub fn configure_tray(app: AppHandle, enabled: bool, unread: u32) -> Result<(), &'static str> {
    let state = app.state::<TrayState>();
    if !enabled {
        if state.0.swap(false, Ordering::AcqRel) {
            // Signing out of the last session must not leave the window inaccessible.
            show(&app);
            if let Some(icon) = app.tray_by_id(ID) {
                let _ = icon.set_visible(false);
            }
        }
        return Ok(());
    }
    let icon = match app.tray_by_id(ID) {
        Some(icon) => icon,
        None => build_icon(&app).map_err(|_| "tray-unavailable")?,
    };
    if !state.0.load(Ordering::Acquire) {
        icon.set_visible(true).map_err(|_| "tray-unavailable")?;
        state.0.store(true, Ordering::Release);
    }
    let title = match unread {
        0 => "Rocket.Chat Client".to_owned(),
        count => format!("Rocket.Chat Client · Непрочитанных: {count}"),
    };
    let _ = icon.set_tooltip(Some(title));
    Ok(())
}
