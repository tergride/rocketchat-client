fn main() {
    const COMMANDS: &[&str] = &[
        "api_request",
        "asset_request",
        "save_asset",
        "upload_start",
        "upload_chunk",
        "upload_end",
        "vault_read",
        "vault_write",
        "tray_available",
        "configure_tray",
        "session_locked",
        "device_status",
        "device_background",
        "device_notify",
        "device_clear_notices",
        "device_watch_notices",
    ];
    let manifest = tauri_build::AppManifest::new().commands(COMMANDS);
    tauri_build::try_build(tauri_build::Attributes::new().app_manifest(manifest))
        .expect("failed to configure application permissions");
}
