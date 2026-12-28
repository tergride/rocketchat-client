use crate::net::{asset_response, request_error, Call, Failure, Network};
use std::io::Write;
use tauri_plugin_dialog::{DialogExt, FilePath};

fn temporary_name() -> String {
    use std::sync::atomic::{AtomicU64, Ordering};
    static NEXT: AtomicU64 = AtomicU64::new(0);
    format!(
        ".rcclient-{}-{}.part",
        std::process::id(),
        NEXT.fetch_add(1, Ordering::Relaxed)
    )
}

#[cfg(desktop)]
fn save_to(
    _app: tauri::AppHandle,
    target: FilePath,
    write: impl FnOnce(&mut std::fs::File) -> Result<(), Failure>,
) -> Result<(), Failure> {
    // Keep an existing destination intact if the network fails halfway through.
    let path = target.into_path().map_err(|_| "save-error")?;
    let partial = path.with_file_name(temporary_name());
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

#[cfg(any(test, target_os = "android"))]
fn stage_document(
    cache: &std::path::Path,
    write: impl FnOnce(&mut std::fs::File) -> Result<(), Failure>,
    open: impl FnOnce() -> Result<std::fs::File, Failure>,
) -> Result<(), Failure> {
    use std::io::Seek;

    // A SAF document may be a non-seekable provider stream. Finish downloading
    // before truncating it. Unlink the staging file immediately, even across a crash.
    let path = cache.join(temporary_name());
    let mut buffer = std::fs::OpenOptions::new()
        .read(true)
        .write(true)
        .create_new(true)
        .open(&path)
        .map_err(|_| "save-error")?;
    std::fs::remove_file(path).map_err(|_| "save-error")?;
    write(&mut buffer)?;
    buffer.rewind().map_err(|_| "save-error")?;
    let mut document = open()?;
    if std::io::copy(&mut buffer, &mut document)
        .and_then(|_| document.flush())
        .is_err()
    {
        // Not all providers support truncation. Never delete a user-selected URI.
        let _ = document.set_len(0);
        return Err("save-error");
    }
    Ok(())
}

#[cfg(target_os = "android")]
fn save_to(
    app: tauri::AppHandle,
    target: FilePath,
    write: impl FnOnce(&mut std::fs::File) -> Result<(), Failure>,
) -> Result<(), Failure> {
    use tauri::Manager;
    use tauri_plugin_fs::{FsExt, OpenOptions};
    let cache = app.path().app_cache_dir().map_err(|_| "save-error")?;
    stage_document(&cache, write, || {
        let mut options = OpenOptions::new();
        options.write(true).create(true).truncate(true);
        app.fs().open(target, options).map_err(|_| "save-error")
    })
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

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn interrupted_download_never_opens_destination() {
        let result = stage_document(
            &std::env::temp_dir(),
            |file| {
                file.write_all(b"partial").unwrap();
                Err("offline")
            },
            || panic!("destination opened before download finished"),
        );
        assert_eq!(result, Err("offline"));
    }

    #[test]
    fn document_receives_complete_body_from_the_beginning() {
        let dir = std::env::temp_dir();
        let path = dir.join(temporary_name());
        stage_document(
            &dir,
            |file| file.write_all(b"complete").map_err(|_| "save-error"),
            || std::fs::File::create_new(&path).map_err(|_| "save-error"),
        )
        .unwrap();
        let bytes = std::fs::read(&path).unwrap();
        std::fs::remove_file(path).unwrap();
        assert_eq!(bytes, b"complete");
    }
}
