#![cfg(target_os = "android")]

use serde::{Deserialize, Serialize};
use serde_json::json;
use tauri::{
    plugin::{Builder, PluginHandle, TauriPlugin},
    Manager, Runtime,
};

pub struct Device<R: Runtime>(PluginHandle<R>);

#[derive(Deserialize)]
struct Entry {
    value: Option<String>,
}

#[derive(Serialize, Deserialize)]
pub struct Status {
    network: String,
    locked: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    delivery: Option<DeliveryStatus>,
}

#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct DeliveryStatus {
    enabled: bool,
    messages_blocked: bool,
    silent_blocked: bool,
    service: bool,
    restricted: bool,
}

#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Notice {
    account: String,
    id: i32,
    ticket: Option<String>,
    title: String,
    body: String,
    public_title: Option<String>,
    public_body: Option<String>,
    silent: bool,
    channel_name: String,
}

impl<R: Runtime> Device<R> {
    pub async fn local_records(&self, request: &str) -> Result<String, &'static str> {
        self.0
            .run_mobile_plugin_async::<Entry>("localRecords", json!({ "request": request }))
            .await
            .ok()
            .and_then(|entry| entry.value)
            .ok_or("storage-unavailable")
    }

    pub async fn read(&self, slot: &str) -> Result<Option<String>, &'static str> {
        self.0
            .run_mobile_plugin_async::<Entry>("read", json!({ "slot": slot }))
            .await
            .map(|entry| entry.value)
            .map_err(|_| "vault-unavailable")
    }

    pub async fn write(&self, slot: &str, value: Option<String>) -> Result<(), &'static str> {
        self.0
            .run_mobile_plugin_async("write", json!({ "slot": slot, "value": value }))
            .await
            .map_err(|_| "vault-unavailable")
    }

    pub async fn status(&self, diagnostics: bool) -> Result<Status, &'static str> {
        self.0
            .run_mobile_plugin_async("status", json!({ "diagnostics": diagnostics }))
            .await
            .map_err(|_| "device-unavailable")
    }

    pub async fn video_fullscreen(&self, fullscreen: bool) -> Result<(), &'static str> {
        self.0
            .run_mobile_plugin_async("videoFullscreen", json!({ "fullscreen": fullscreen }))
            .await
            .map_err(|_| "device-unavailable")
    }

    pub async fn background(
        &self,
        enable: bool,
        channel: &str,
        body: &str,
    ) -> Result<(), &'static str> {
        self.0
            .run_mobile_plugin_async(
                "background",
                json!({ "enable": enable, "channel": channel, "body": body }),
            )
            .await
            .map_err(|_| "background-unavailable")
    }

    pub async fn show(&self, notice: Notice) -> Result<(), &'static str> {
        self.0
            .run_mobile_plugin_async("showNotice", notice)
            .await
            .map_err(|_| "notification-unavailable")
    }

    pub async fn clear(&self, account: String, ids: Option<Vec<i32>>) -> Result<(), &'static str> {
        self.0
            .run_mobile_plugin_async("clearNotices", json!({ "account": account, "ids": ids }))
            .await
            .map_err(|_| "notification-unavailable")
    }

    pub async fn watch(
        &self,
        channel: tauri::ipc::Channel<serde_json::Value>,
    ) -> Result<(), &'static str> {
        self.0
            .run_mobile_plugin_async("watchTaps", json!({ "channel": channel }))
            .await
            .map_err(|_| "notification-unavailable")
    }
}

pub fn init<R: Runtime>() -> TauriPlugin<R> {
    Builder::new("rc-device")
        .setup(|app, api| {
            let plugin = api.register_android_plugin("org.rcclient.device", "DevicePlugin")?;
            app.manage(Device(plugin));
            Ok(())
        })
        .build()
}
