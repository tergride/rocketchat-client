fn main() {
    const COMMANDS: &[&str] = &[
        "check_update",
        "install_update",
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
    println!("cargo:rerun-if-changed=icons/icon.ico");
    let manifest = tauri_build::AppManifest::new().commands(COMMANDS);
    tauri_build::try_build(tauri_build::Attributes::new().app_manifest(manifest))
        .expect("failed to configure application permissions");
}
