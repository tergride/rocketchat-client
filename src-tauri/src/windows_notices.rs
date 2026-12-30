use crate::net::Failure;
use base64::{engine::general_purpose::URL_SAFE_NO_PAD, Engine};
use std::sync::Mutex;
use tauri::ipc::Channel;
use windows::{
    core::{h, IInspectable, HSTRING},
    Data::Xml::Dom::XmlDocument,
    Foundation::TypedEventHandler,
    UI::Notifications::{ToastNotification, ToastNotificationManager},
};

#[derive(Default)]
pub struct Listener(Mutex<Option<Channel<serde_json::Value>>>);

#[derive(serde::Deserialize)]
pub struct Notice {
    account: String,
    id: i32,
    title: String,
    body: String,
    silent: bool,
}

fn group(account: &str) -> Result<String, Failure> {
    if account.len() != 64
        || !account
            .bytes()
            .all(|c| c.is_ascii_hexdigit() && !c.is_ascii_uppercase())
    {
        return Err("invalid-account");
    }
    // Fit 96 bits of the server/user digest in the 16-character toast group.
    let mut prefix = [0; 12];
    for (i, byte) in prefix.iter_mut().enumerate() {
        *byte =
            u8::from_str_radix(&account[i * 2..i * 2 + 2], 16).map_err(|_| "invalid-account")?;
    }
    Ok(URL_SAFE_NO_PAD.encode(prefix))
}

#[tauri::command]
pub fn device_watch_notices(
    listener: tauri::State<'_, Listener>,
    channel: Channel<serde_json::Value>,
) -> Result<(), Failure> {
    *listener.0.lock().map_err(|_| "notification-error")? = Some(channel);
    Ok(())
}

fn content(notice: &Notice) -> windows::core::Result<XmlDocument> {
    let xml = XmlDocument::new()?;
    xml.LoadXml(h!(r#"<toast><visual><binding template="ToastGeneric"><text/><text/></binding></visual></toast>"#))?;
    let fields = xml.GetElementsByTagName(h!("text"))?;
    fields
        .Item(0)?
        .SetInnerText(&HSTRING::from(&notice.title))?;
    fields.Item(1)?.SetInnerText(&HSTRING::from(&notice.body))?;
    if notice.silent {
        let audio = xml.CreateElement(h!("audio"))?;
        audio.SetAttribute(h!("silent"), h!("true"))?;
        xml.DocumentElement()?.AppendChild(&audio)?;
    }
    Ok(xml)
}

fn show(
    app_id: &str,
    group: &str,
    notice: Notice,
    channel: Option<Channel<serde_json::Value>>,
) -> windows::core::Result<()> {
    let id = notice.id;
    let toast = ToastNotification::CreateToastNotification(&content(&notice)?)?;
    toast.SetGroup(&HSTRING::from(group))?;
    toast.SetTag(&HSTRING::from(id.to_string()))?;
    if let Some(channel) = channel {
        toast.Activated(&TypedEventHandler::<ToastNotification, IInspectable>::new(
            move |_, _| {
                let _ = channel.send(serde_json::json!({ "id": id }));
                Ok(())
            },
        ))?;
    }
    ToastNotificationManager::CreateToastNotifierWithId(&HSTRING::from(app_id))?.Show(&toast)
}

#[tauri::command]
pub fn device_notify(
    app: tauri::AppHandle,
    listener: tauri::State<'_, Listener>,
    notice: Notice,
) -> Result<(), Failure> {
    let group = group(&notice.account)?;
    if notice.id < 2 || notice.title.len() > 1024 || notice.body.len() > 2048 {
        return Err("invalid-notification");
    }
    let channel = listener.0.lock().map_err(|_| "notification-error")?.clone();
    show(&app.config().identifier, &group, notice, channel).map_err(|_| "notification-error")
}

#[tauri::command]
pub fn device_clear_notices(
    app: tauri::AppHandle,
    account: String,
    ids: Option<Vec<i32>>,
) -> Result<(), Failure> {
    let group = HSTRING::from(group(&account)?);
    let id = HSTRING::from(&app.config().identifier);
    let history = ToastNotificationManager::History().map_err(|_| "notification-error")?;
    if let Some(tags) = ids {
        if tags.len() > 256 || tags.iter().any(|tag| *tag < 2) {
            return Err("invalid-notification");
        }
        for tag in tags {
            history
                .RemoveGroupedTagWithId(&HSTRING::from(tag.to_string()), &group, &id)
                .map_err(|_| "notification-error")?;
        }
        return Ok(());
    }
    history
        .RemoveGroupWithId(&group, &id)
        .map_err(|_| "notification-error")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn stable_groups_reject_partial_or_invalid_accounts() {
        let key = "01".repeat(32);
        assert_eq!(group(&key).unwrap(), "AQEBAQEBAQEBAQEB");
        assert_ne!(group(&key), group(&"02".repeat(32)));
        assert!(group(&key[..24]).is_err());
        assert!(group(&("a".repeat(63) + "!")).is_err());
        assert!(group("").is_err());
        assert!(group("demo").is_err());
    }

    #[test]
    fn toast_text_is_not_markup() {
        let notice = Notice {
            account: "01".repeat(32),
            id: 2,
            silent: true,
            title: "A & B".into(),
            body: "<audio/>".into(),
        };
        let xml = content(&notice).unwrap();
        assert_eq!(
            xml.GetElementsByTagName(h!("audio"))
                .unwrap()
                .Length()
                .unwrap(),
            1
        );
        assert_eq!(
            xml.GetElementsByTagName(h!("text"))
                .unwrap()
                .Item(1)
                .unwrap()
                .InnerText()
                .unwrap(),
            "<audio/>"
        );
    }
}
