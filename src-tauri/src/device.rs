use crate::net::Failure;
use tauri_plugin_rc_device::{Notice, Status};

pub type Device<'a> = tauri::State<'a, tauri_plugin_rc_device::Device<tauri::Wry>>;

#[tauri::command]
pub async fn device_records(device: Device<'_>, request: String) -> Result<String, Failure> {
    if request.len() > 2 * 1024 * 1024 {
        return Err("invalid-records");
    }
    let input: serde_json::Value = serde_json::from_str(&request).map_err(|_| "invalid-records")?;
    match input.get("op").and_then(|value| value.as_str()) {
        Some(
            "open" | "space" | "cleaned" | "begin" | "list" | "read" | "write" | "batch" | "commit"
            | "abort",
        ) => device.local_records(&request).await,
        _ => Err("invalid-records"),
    }
}

#[tauri::command]
pub async fn device_status(
    device: Device<'_>,
    diagnostics: Option<bool>,
) -> Result<Status, Failure> {
    device.status(diagnostics.unwrap_or_default()).await
}

#[tauri::command]
pub async fn device_video_fullscreen(device: Device<'_>, fullscreen: bool) -> Result<(), Failure> {
    device.video_fullscreen(fullscreen).await
}

#[tauri::command]
pub async fn device_background(
    device: Device<'_>,
    enable: bool,
    channel: String,
    body: String,
) -> Result<(), Failure> {
    device.background(enable, &channel, &body).await
}

#[tauri::command]
pub async fn device_notify(device: Device<'_>, notice: Notice) -> Result<(), Failure> {
    device.show(notice).await
}

#[tauri::command]
pub async fn device_clear_notices(
    device: Device<'_>,
    account: String,
    ids: Option<Vec<i32>>,
) -> Result<(), Failure> {
    device.clear(account, ids).await
}

#[tauri::command]
pub async fn device_watch_notices(
    device: Device<'_>,
    channel: tauri::ipc::Channel<serde_json::Value>,
) -> Result<(), Failure> {
    device.watch(channel).await
}
