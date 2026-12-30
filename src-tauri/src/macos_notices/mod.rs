mod center;
mod identity;

use crate::net::Failure;
use serde_json::{json, Value};
use std::sync::{Arc, Mutex};
use tauri::{ipc::Channel, Manager};

#[derive(Default)]
struct Delivery {
    receiver: Option<Channel<Value>>,
    pending: Option<Value>,
}

#[derive(Default, Clone)]
pub struct Listener(Arc<Mutex<Delivery>>);

#[derive(serde::Deserialize)]
pub struct Notice {
    account: String,
    id: i32,
    title: String,
    body: String,
    silent: bool,
}

pub fn setup(app: &mut tauri::App) -> Result<(), Box<dyn std::error::Error>> {
    let listener = app.state::<Listener>().inner().clone();
    center::install(Box::new(move |account, id| {
        let event = json!({ "id": id, "account": account });
        if let Ok(mut delivery) = listener.0.lock() {
            if let Some(channel) = &delivery.receiver {
                if channel.send(event.clone()).is_ok() {
                    return;
                }
            }
            delivery.pending = Some(event);
        }
    }));
    Ok(())
}

#[tauri::command]
pub fn device_watch_notices(
    listener: tauri::State<'_, Listener>,
    channel: Channel<Value>,
) -> Result<(), Failure> {
    let mut delivery = listener.0.lock().map_err(|_| "notification-error")?;
    if let Some(event) = delivery.pending.take() {
        channel.send(event).map_err(|_| "notification-error")?;
    }
    delivery.receiver = Some(channel);
    Ok(())
}

#[tauri::command]
pub async fn device_notice_permission(request: bool) -> bool {
    center::permission(request).await
}

#[tauri::command]
pub async fn device_notify(notice: Notice) -> Result<(), Failure> {
    center::show(
        &notice.account,
        notice.id,
        &notice.title,
        &notice.body,
        notice.silent,
    )
    .await
    .then_some(())
    .ok_or("notification-error")
}

#[tauri::command]
pub async fn device_clear_notices(account: String, ids: Option<Vec<i32>>) -> Result<(), Failure> {
    if ids.as_ref().is_some_and(|ids| ids.len() > 256) {
        return Err("invalid-notification");
    }
    center::clear(account, ids)
        .await
        .then_some(())
        .ok_or("notification-error")
}
