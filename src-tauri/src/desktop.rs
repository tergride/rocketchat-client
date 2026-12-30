use std::sync::{
    atomic::{AtomicBool, Ordering},
    OnceLock,
};
use tauri::{
    menu::{MenuBuilder, MenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    AppHandle, Manager, WindowEvent,
};

const ID: &str = "rcclient-tray";

#[derive(Default)]
pub struct TrayState {
    enabled: AtomicBool,
    items: OnceLock<TrayItems>,
}

struct TrayItems {
    open: MenuItem<tauri::Wry>,
    quit: MenuItem<tauri::Wry>,
}

#[derive(serde::Deserialize)]
pub struct TrayLabels {
    open: String,
    quit: String,
    title: String,
}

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
            && window.state::<TrayState>().enabled.load(Ordering::Acquire)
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

#[tauri::command]
pub fn quit_app(app: AppHandle) {
    app.state::<TrayState>()
        .enabled
        .store(false, Ordering::Release);
    app.exit(0);
}

fn build_icon(app: &AppHandle, labels: &TrayLabels) -> tauri::Result<tauri::tray::TrayIcon> {
    let items = TrayItems {
        open: MenuItem::with_id(app, "tray-open", &labels.open, true, None::<&str>)?,
        quit: MenuItem::with_id(app, "tray-quit", &labels.quit, true, None::<&str>)?,
    };
    let menu = MenuBuilder::new(app)
        .item(&items.open)
        .separator()
        .item(&items.quit)
        .build()?;
    let mut builder = TrayIconBuilder::with_id(ID)
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(|app, event| match event.id().as_ref() {
            "tray-open" => show(app),
            "tray-quit" => quit_app(app.clone()),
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
    let icon = builder.build(app)?;
    let _ = app.state::<TrayState>().items.set(items);
    Ok(icon)
}

#[tauri::command]
pub fn configure_tray(
    app: AppHandle,
    enabled: bool,
    labels: TrayLabels,
) -> Result<(), &'static str> {
    let state = app.state::<TrayState>();
    if !enabled {
        if state.enabled.swap(false, Ordering::AcqRel) {
            // Signing out of the last session must not leave the window inaccessible.
            show(&app);
            if let Some(icon) = app.tray_by_id(ID) {
                let _ = icon.set_visible(false);
            }
        }
        return Ok(());
    }
    // Keep the installed menu and update its items in place, including on Linux.
    let icon = match app.tray_by_id(ID) {
        Some(icon) => {
            if let Some(items) = state.items.get() {
                if items.open.text().ok().as_ref() != Some(&labels.open) {
                    items
                        .open
                        .set_text(&labels.open)
                        .map_err(|_| "tray-unavailable")?;
                    items
                        .quit
                        .set_text(&labels.quit)
                        .map_err(|_| "tray-unavailable")?;
                }
            }
            icon
        }
        None => build_icon(&app, &labels).map_err(|_| "tray-unavailable")?,
    };
    if !state.enabled.load(Ordering::Acquire) {
        icon.set_visible(true).map_err(|_| "tray-unavailable")?;
        state.enabled.store(true, Ordering::Release);
    }
    let _ = icon.set_tooltip(Some(labels.title));
    Ok(())
}
