use crate::net::{read_reply, request, request_error, Call, Failure, Network, Reply};
use base64::prelude::{Engine, BASE64_STANDARD};
use bytes::Bytes;
use futures_util::stream;
use reqwest::{multipart, Body, Method};
use std::collections::HashMap;
use std::sync::Mutex;
use std::time::Duration;
use tokio::sync::mpsc;

struct Upload {
    tx: mpsc::Sender<Bytes>,
    remaining: u64,
    task: tokio::task::JoinHandle<Result<Reply, Failure>>,
}

#[derive(Default)]
pub struct Uploads(Mutex<HashMap<String, Upload>>);

fn validate_name(name: &str) -> bool {
    !name.trim().is_empty()
        && name.len() <= 1024
        && !name
            .chars()
            .any(|c| c.is_control() || matches!(c, '/' | '\\'))
}

#[derive(serde::Deserialize)]
#[serde(deny_unknown_fields)]
struct CustomFields {
    #[serde(rename = "_id")]
    id: Option<String>,
    name: String,
    aliases: Option<String>,
}

fn custom_target(path: &str) -> Option<(&'static str, bool)> {
    match path {
        "/api/v1/assets.setAsset" => Some(("asset", false)),
        "/api/v1/emoji-custom.create" => Some(("emoji", false)),
        "/api/v1/emoji-custom.update" => Some(("emoji", true)),
        "/api/v1/custom-sounds.create" => Some(("sound", false)),
        "/api/v1/custom-sounds.update" => Some(("sound", true)),
        _ => None,
    }
}

#[derive(serde::Deserialize)]
pub struct UploadFile {
    name: String,
    mime: String,
    size: u64,
    content: Option<String>,
    #[serde(rename = "avatarUserId")]
    avatar_user_id: Option<String>,
    fields: Option<CustomFields>,
}

#[tauri::command]
pub async fn upload_start(
    net: tauri::State<'_, Network>,
    uploads: tauri::State<'_, Uploads>,
    id: String,
    call: Call,
    file: UploadFile,
) -> Result<(), Failure> {
    let UploadFile {
        name,
        mime,
        size,
        content: metadata,
        avatar_user_id,
        fields,
    } = file;
    let avatar = call.path == "/api/v1/users.setAvatar";
    let custom = custom_target(&call.path);
    let mut form = multipart::Form::new();
    if let Some(user_id) = avatar_user_id {
        if !avatar || metadata.is_some() || !validate_name(&user_id) {
            return Err("invalid-upload");
        }
        form = form.text("userId", user_id);
    }
    let field = match (custom, fields) {
        (Some((field, update)), Some(data)) => {
            if metadata.is_some()
                || data.name.trim().is_empty()
                || data.name.len() > 1024
                || data.id.is_some() != update
                || (!update && size == 0)
                || (field == "asset"
                    && (data.name.len() > 96
                        || !data
                            .name
                            .bytes()
                            .all(|b| b.is_ascii_alphanumeric() || b == b'_')))
                || (field == "sound" && size > 5 * 1024 * 1024)
            {
                return Err("invalid-upload");
            }
            if let Some(item) = data.id {
                if !validate_name(&item) {
                    return Err("invalid-upload");
                }
                form = form.text("_id", item);
            }
            if let Some(aliases) = data.aliases {
                if field != "emoji" || aliases.len() > 32768 {
                    return Err("invalid-upload");
                }
                form = form.text("aliases", aliases);
            }
            form = form.text(
                if field == "asset" {
                    "assetName"
                } else {
                    "name"
                },
                data.name,
            );
            field
        }
        (None, None) if avatar && size > 0 => "image",
        (None, None) if call.path.starts_with("/api/v1/rooms.media/") && size > 0 => "file",
        _ => return Err("invalid-upload"),
    };
    if size > 0 && !validate_name(&name) {
        return Err("invalid-upload");
    }
    let req = request(&net, &call, Method::POST, false)?;
    // Bound the bytes waiting for the network, even when sending large videos.
    let (tx, rx) = mpsc::channel::<Bytes>(2);
    if size > 0 {
        let content = stream::unfold(rx, |mut rx| async move {
            rx.recv()
                .await
                .map(|chunk| (Ok::<_, std::io::Error>(chunk), rx))
        });
        let part = multipart::Part::stream_with_length(Body::wrap_stream(content), size)
            .file_name(name)
            .mime_str(&mime)
            .map_err(|_| "invalid-upload")?;
        form = form.part(field, part);
    }
    if let Some(value) = metadata {
        if value.len() > 32768 {
            return Err("invalid-upload");
        }
        form = form.text(if avatar { "service" } else { "content" }, value);
    }
    let mut active = uploads.0.lock().map_err(|_| "upload-error")?;
    if active.contains_key(&id) || active.len() >= 16 {
        return Err("busy");
    }
    let task = tokio::spawn(async move {
        let res = req
            .multipart(form)
            .timeout(Duration::from_secs(3600))
            .send()
            .await
            .map_err(request_error)?;
        read_reply(res).await
    });
    active.insert(
        id,
        Upload {
            tx,
            remaining: size,
            task,
        },
    );
    Ok(())
}

fn chunk_data<'a>(
    body: &'a tauri::ipc::InvokeBody,
    header: Option<&'a str>,
) -> Result<(&'a str, Bytes), Failure> {
    const LIMIT: usize = 1024 * 1024;
    let (id, data) = match body {
        tauri::ipc::InvokeBody::Raw(data) if data.len() <= LIMIT => (
            header.ok_or("invalid-upload")?,
            Bytes::copy_from_slice(data),
        ),
        // Android transports command arguments as JSON, including binary invocations.
        tauri::ipc::InvokeBody::Json(value) => {
            let id = value["id"].as_str().ok_or("invalid-upload")?;
            let encoded = value["base64"].as_str().ok_or("invalid-upload")?;
            if encoded.len() > LIMIT.div_ceil(3) * 4 {
                return Err("invalid-upload");
            }
            let bytes = BASE64_STANDARD
                .decode(encoded)
                .map_err(|_| "invalid-upload")?;
            (id, Bytes::from(bytes))
        }
        _ => return Err("invalid-upload"),
    };
    if id.is_empty() || id.len() > 64 || data.len() > LIMIT || data.is_empty() {
        return Err("invalid-upload");
    }
    Ok((id, data))
}

#[tauri::command]
pub async fn upload_chunk(
    uploads: tauri::State<'_, Uploads>,
    request: tauri::ipc::Request<'_>,
) -> Result<(), Failure> {
    let header = request
        .headers()
        .get("x-upload-id")
        .and_then(|v| v.to_str().ok());
    let (id, data) = chunk_data(request.body(), header)?;
    let tx = {
        let mut active = uploads.0.lock().map_err(|_| "upload-error")?;
        let upload = active.get_mut(id).ok_or("cancelled")?;
        upload.remaining = upload
            .remaining
            .checked_sub(data.len() as u64)
            .ok_or("invalid-upload")?;
        upload.tx.clone()
    };
    tx.send(data).await.map_err(|_| "upload-ended")
}

#[tauri::command]
pub async fn upload_end(
    uploads: tauri::State<'_, Uploads>,
    id: String,
    cancel: bool,
) -> Result<Reply, Failure> {
    let Upload {
        task,
        tx,
        remaining,
    } = uploads
        .0
        .lock()
        .map_err(|_| "upload-error")?
        .remove(&id)
        .ok_or("cancelled")?;
    drop(tx);
    if cancel || remaining != 0 && !task.is_finished() {
        task.abort();
        return Err("cancelled");
    }
    task.await.map_err(|_| "upload-error")?
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn desktop_and_android_chunks_have_the_same_bytes_and_limits() {
        use tauri::ipc::InvokeBody;
        let raw = InvokeBody::Raw(vec![0, 1, 254, 255]);
        let mobile =
            |data: &str| InvokeBody::Json(serde_json::json!({"id":"upload", "base64":data}));
        let android = mobile("AAH+/w==");
        assert_eq!(chunk_data(&raw, Some("upload")), chunk_data(&android, None));
        assert!(chunk_data(&raw, None).is_err());
        assert!(chunk_data(&mobile(""), None).is_err());
        assert!(chunk_data(&mobile("###"), None).is_err());
        assert!(chunk_data(&mobile(&"A".repeat(1_398_104)), None).is_err());
        assert!(chunk_data(&InvokeBody::Raw(vec![1; 1024 * 1024 + 1]), Some("upload")).is_err());
    }

    #[test]
    fn only_resource_updates_allow_multipart_without_a_file() {
        assert_eq!(
            custom_target("/api/v1/emoji-custom.update"),
            Some(("emoji", true))
        );
        assert_eq!(
            custom_target("/api/v1/custom-sounds.create"),
            Some(("sound", false))
        );
        assert_eq!(
            custom_target("/api/v1/assets.setAsset"),
            Some(("asset", false))
        );
        assert_eq!(custom_target("/api/v1/assets.unsetAsset"), None);
        assert_eq!(custom_target("/api/v1/emoji-custom.delete"), None);
        assert_eq!(custom_target("/api/v1/emoji-custom.update/other"), None);
    }

    #[test]
    fn require_a_simple_file_name() {
        assert!(validate_name("Снимок 1.png"));
        for name in [" ", "../a", "x\r\nname", "a\\b"] {
            assert!(!validate_name(name));
        }
    }
}
