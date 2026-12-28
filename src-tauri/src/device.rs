use crate::net::Failure;
use tauri_plugin_rc_device::{Notice, Status};

pub type Device<'a> = tauri::State<'a, tauri_plugin_rc_device::Device<tauri::Wry>>;

#[tauri::command]
pub async fn device_status(device: Device<'_>) -> Result<Status, Failure> {
    device.status().await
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
pub async fn device_clear_notices(device: Device<'_>, account: String) -> Result<(), Failure> {
    device.clear(account).await
}

#[tauri::command]
pub async fn device_watch_notices(
    device: Device<'_>,
    channel: tauri::ipc::Channel<serde_json::Value>,
) -> Result<(), Failure> {
    device.watch(channel).await
}
