use std::{fs, path::PathBuf};
use tauri::Manager;

pub struct Graphics {
    path: PathBuf,
    startup: bool,
}

impl Graphics {
    fn new(path: PathBuf) -> Self {
        let startup = Self::read(&path);
        Self { path, startup }
    }

    fn read(path: &std::path::Path) -> bool {
        !matches!(fs::read(path).as_deref(), Ok(b"off"))
    }

    fn preference(&self, enabled: Option<bool>) -> Result<(bool, bool), &'static str> {
        if let Some(value) = enabled {
            let parent = self.path.parent().ok_or("save-error")?;
            fs::create_dir_all(parent).map_err(|_| "save-error")?;
            fs::write(&self.path, if value { "on" } else { "off" }).map_err(|_| "save-error")?;
        }
        Ok((self.startup, Self::read(&self.path)))
    }
}

#[tauri::command]
pub fn hardware_acceleration(
    state: tauri::State<'_, Graphics>,
    enabled: Option<bool>,
) -> Result<(bool, bool), &'static str> {
    state.preference(enabled)
}

pub fn setup(app: &mut tauri::App) -> Result<(), Box<dyn std::error::Error>> {
    let dir = app.path().app_local_data_dir()?;
    #[cfg(windows)]
    let dir = std::env::var_os("WEBVIEW2_USER_DATA_FOLDER")
        .map(PathBuf::from)
        .filter(|path| path.is_absolute())
        .map(|path| path.join(&app.config().identifier))
        .unwrap_or(dir);
    let graphics = Graphics::new(dir.join("hardware-acceleration"));
    let enabled = graphics.startup;
    app.manage(graphics);

    #[cfg(windows)]
    {
        // WebView2 reads the arguments only when creating the browser environment.
        let config = app
            .config()
            .app
            .windows
            .iter()
            .find(|window| window.label == "main")
            .ok_or("missing main window")?;
        let mut builder = tauri::WebviewWindowBuilder::from_config(app, config)?;
        if !enabled {
            builder = builder.additional_browser_args("--disable-gpu");
        }
        builder.build()?;
    }
    #[cfg(target_os = "linux")]
    if !enabled {
        let window = app
            .get_webview_window("main")
            .ok_or("missing main window")?;
        window.with_webview(|webview| {
            use webkit2gtk::{HardwareAccelerationPolicy, SettingsExt, WebViewExt};
            if let Some(settings) = webview.inner().settings() {
                settings.set_hardware_acceleration_policy(HardwareAccelerationPolicy::Never);
            }
        })?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn graphics_setting_is_applied_only_on_next_launch() {
        let path = std::env::temp_dir().join(format!("rc-graphics-{}", std::process::id()));
        let graphics = Graphics::new(path.clone());
        assert_eq!(graphics.preference(None), Ok((true, true)));
        assert_eq!(graphics.preference(Some(false)), Ok((true, false)));
        let restarted = Graphics::new(path.clone());
        assert_eq!(restarted.preference(None), Ok((false, false)));
        assert_eq!(restarted.preference(Some(true)), Ok((false, true)));
        assert!(Graphics::new(path.clone()).startup);
        fs::remove_file(path).unwrap();
    }
}
