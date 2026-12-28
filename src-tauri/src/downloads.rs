use crate::net::{asset_response, request_error, Call, Failure, Network};
use std::io::Write;
use tauri_plugin_dialog::{DialogExt, FilePath};

#[cfg(desktop)]
fn save_to(
    _app: tauri::AppHandle,
    target: FilePath,
    write: impl FnOnce(&mut std::fs::File) -> Result<(), Failure>,
) -> Result<(), Failure> {
    use std::sync::atomic::{AtomicU64, Ordering};
    static NEXT: AtomicU64 = AtomicU64::new(0);

    // Keep an existing destination intact if the network fails halfway through.
    let path = target.into_path().map_err(|_| "save-error")?;
    let partial = path.with_file_name(format!(
        ".rcclient-{}-{}.part",
        std::process::id(),
        NEXT.fetch_add(1, Ordering::Relaxed)
    ));
    let mut options = std::fs::OpenOptions::new();
    options.create_new(true).write(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        options.mode(0o600);
    }
    let mut file = options.open(&partial).map_err(|_| "save-error")?;
    let result = write(&mut file);
    drop(file);
    let result = result.and_then(|_| std::fs::rename(&partial, path).map_err(|_| "save-error"));
    if result.is_err() {
        let _ = std::fs::remove_file(partial);
    }
    result
}

#[cfg(target_os = "android")]
fn save_to(
    app: tauri::AppHandle,
    target: FilePath,
    write: impl FnOnce(&mut std::fs::File) -> Result<(), Failure>,
) -> Result<(), Failure> {
    use tauri_plugin_fs::{FsExt, OpenOptions};
    let mut options = OpenOptions::new();
    options.write(true).create(true).truncate(true);
    let mut file = app.fs().open(target, options).map_err(|_| "save-error")?;
    write(&mut file)
}

#[tauri::command]
pub async fn save_asset(
    app: tauri::AppHandle,
    net: tauri::State<'_, Network>,
    call: Call,
    limit: u64,
    name: String,
) -> Result<bool, Failure> {
    if name.trim().is_empty()
        || name.len() > 1024
        || name.starts_with('.')
        || name
            .chars()
            .any(|c| c.is_control() || matches!(c, '/' | '\\' | ':'))
    {
        return Err("invalid-path");
    }
    let dialog = app.dialog().file().set_file_name(name);
    let Some(target) = tauri::async_runtime::spawn_blocking(move || dialog.blocking_save_file())
        .await
        .map_err(|_| "save-error")?
    else {
        return Ok(false);
    };
    let mut body = asset_response(&net, &call, limit).await?;
    // Pull a chunk only after the previous write. No file buffers cross the IPC boundary.
    tauri::async_runtime::spawn_blocking(move || {
        save_to(app, target, |file| {
            let mut remaining = limit;
            while let Some(bytes) =
                tauri::async_runtime::block_on(body.chunk()).map_err(request_error)?
            {
                remaining = remaining
                    .checked_sub(bytes.len() as u64)
                    .ok_or("file-too-large")?;
                file.write_all(&bytes).map_err(|_| "save-error")?;
            }
            file.flush().map_err(|_| "save-error")
        })
    })
    .await
    .map_err(|_| "save-error")??;
    Ok(true)
}
