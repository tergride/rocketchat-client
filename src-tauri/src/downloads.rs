use crate::net::{asset_response, request_error, Call, Failure, Network};
use std::io::Write;
use tauri_plugin_dialog::{DialogExt, FilePath};

use std::collections::{hash_map::Entry, HashMap};
use std::sync::Mutex;
use tokio::sync::oneshot;

#[derive(Default)]
pub struct AssetRequests(Mutex<HashMap<String, Option<oneshot::Sender<()>>>>);

struct Pending<'a> {
    requests: &'a AssetRequests,
    id: String,
}

impl Drop for Pending<'_> {
    fn drop(&mut self) {
        if let Ok(mut requests) = self.requests.0.lock() {
            requests.remove(&self.id);
        }
    }
}

impl AssetRequests {
    fn register(&self, id: String) -> Result<(Pending<'_>, oneshot::Receiver<()>), Failure> {
        if id.is_empty() || id.len() > 64 {
            return Err("invalid-path");
        }
        let mut requests = self.0.lock().map_err(|_| "busy")?;
        let Entry::Vacant(slot) = requests.entry(id.clone()) else {
            return Err("busy");
        };
        let (tx, rx) = oneshot::channel();
        slot.insert(Some(tx));
        Ok((Pending { requests: self, id }, rx))
    }

    fn cancel(&self, id: &str) -> Result<(), Failure> {
        let tx = self
            .0
            .lock()
            .map_err(|_| "busy")?
            .get_mut(id)
            .and_then(Option::take);
        if let Some(tx) = tx {
            let _ = tx.send(());
        }
        Ok(())
    }
}

#[tauri::command]
pub fn cancel_asset_request(
    requests: tauri::State<'_, AssetRequests>,
    id: String,
) -> Result<(), Failure> {
    requests.cancel(&id)
}

#[tauri::command]
pub async fn asset_request(
    net: tauri::State<'_, Network>,
    requests: tauri::State<'_, AssetRequests>,
    id: Option<String>,
    call: Call,
    limit: u64,
    chunks: tauri::ipc::Channel<tauri::ipc::Response>,
) -> Result<String, Failure> {
    let Some(id) = id else {
        return read_asset(&net, &call, limit, &chunks).await;
    };
    let (_pending, cancelled) = requests.register(id)?;
    // The first empty frame acknowledges registration so even an immediate cancel is not lost.
    chunks
        .send(tauri::ipc::Response::new(Vec::<u8>::new()))
        .map_err(|_| "cancelled")?;
    tokio::select! {
        biased;
        _ = cancelled => Err("cancelled"),
        result = read_asset(&net, &call, limit, &chunks) => result,
    }
}

async fn read_asset(
    net: &Network,
    call: &Call,
    limit: u64,
    chunks: &tauri::ipc::Channel<tauri::ipc::Response>,
) -> Result<String, Failure> {
    let mut res = asset_response(net, call, limit).await?;
    let mime = res
        .headers()
        .get("content-type")
        .and_then(|v| v.to_str().ok())
        .unwrap_or("application/octet-stream")
        .to_owned();
    let mut size = 0u64;
    while let Some(data) = res.chunk().await.map_err(request_error)? {
        if data.is_empty() {
            continue;
        }
        size += data.len() as u64;
        if size > limit {
            return Err("file-too-large");
        }
        chunks
            .send(tauri::ipc::Response::new(data.to_vec()))
            .map_err(|_| "cancelled")?;
    }
    // IPC can deliver the command result before the last binary frame.
    chunks
        .send(tauri::ipc::Response::new(Vec::<u8>::new()))
        .map_err(|_| "cancelled")?;
    Ok(mime)
}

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
    fn cancellation_only_targets_live_request_and_releases_id_on_drop() {
        let requests = AssetRequests::default();
        let (first, mut cancelled) = requests.register("first".into()).unwrap();
        let (_other, mut untouched) = requests.register("other".into()).unwrap();
        requests.cancel("first").unwrap();
        requests.cancel("first").unwrap();
        assert_eq!(cancelled.try_recv(), Ok(()));
        assert_eq!(
            untouched.try_recv(),
            Err(oneshot::error::TryRecvError::Empty)
        );
        assert!(matches!(requests.register("first".into()), Err("busy")));
        drop(first);
        requests.cancel("first").unwrap();
        let (next, mut active) = requests.register("first".into()).unwrap();
        assert_eq!(active.try_recv(), Err(oneshot::error::TryRecvError::Empty));
        drop(next);
        assert_eq!(active.try_recv(), Err(oneshot::error::TryRecvError::Closed));
    }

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
