use crate::net::Failure;
use dbus::{
    arg::{PropMap, Variant},
    blocking::{BlockingSender, Connection},
    message::MatchRule,
    Message,
};
use serde_json::Value;
use std::{
    collections::HashMap,
    sync::{mpsc, Arc, Mutex},
    time::Duration,
};
use tauri::ipc::Channel;
use tokio::sync::oneshot;

const SERVICE: &str = "org.freedesktop.Notifications";
const PATH: &str = "/org/freedesktop/Notifications";
const ERROR: Failure = "notification-error";
type Callback = Arc<Mutex<Option<Channel<Value>>>>;
type ResultCode = Result<(), Failure>;
type Request = (Action, oneshot::Sender<ResultCode>);

#[derive(Default)]
pub struct Listener {
    callback: Callback,
    queue: Mutex<Option<mpsc::SyncSender<Request>>>,
}

#[derive(serde::Deserialize)]
pub struct Notice {
    account: String,
    id: i32,
    title: String,
    body: String,
    silent: bool,
    #[serde(default)]
    sticky: bool,
    #[serde(default)]
    temporary: bool,
}

enum Action {
    Show(Notice),
    Close(String, Option<Vec<i32>>),
}

fn valid_account(account: &str) -> bool {
    account.len() == 64
        && account
            .bytes()
            .all(|c| c.is_ascii_hexdigit() && !c.is_ascii_uppercase())
}

#[tauri::command]
pub fn device_watch_notices(
    listener: tauri::State<'_, Listener>,
    channel: Channel<Value>,
) -> ResultCode {
    *listener.callback.lock().map_err(|_| ERROR)? = Some(channel);
    Ok(())
}

#[tauri::command]
pub async fn device_notify(listener: tauri::State<'_, Listener>, notice: Notice) -> ResultCode {
    if !valid_account(&notice.account)
        || notice.id < 2
        || notice.title.len() > 1024
        || notice.body.len() > 2048
    {
        return Err("invalid-notification");
    }
    listener.dispatch(Action::Show(notice)).await
}

#[tauri::command]
pub async fn device_clear_notices(
    listener: tauri::State<'_, Listener>,
    account: String,
    ids: Option<Vec<i32>>,
) -> ResultCode {
    if !valid_account(&account)
        || ids
            .as_ref()
            .is_some_and(|ids| ids.len() > 256 || ids.iter().any(|id| *id < 2))
    {
        return Err("invalid-notification");
    }
    listener.dispatch(Action::Close(account, ids)).await
}

impl Listener {
    async fn dispatch(&self, action: Action) -> ResultCode {
        let (reply, result) = oneshot::channel();
        {
            let mut queue = self.queue.lock().map_err(|_| ERROR)?;
            if queue.is_none() {
                if matches!(action, Action::Close(..)) {
                    return Ok(());
                }
                let callback = self.callback.clone();
                let (send, receive) = mpsc::sync_channel(256);
                std::thread::Builder::new()
                    .name("notification-bus".into())
                    .spawn(move || deliver(receive, callback))
                    .map_err(|_| ERROR)?;
                *queue = Some(send);
            }
            queue
                .as_ref()
                .ok_or(ERROR)?
                .try_send((action, reply))
                .map_err(|_| ERROR)?;
        }
        result.await.map_err(|_| ERROR)?
    }
}

#[derive(Default)]
struct Active {
    // IDs belong to one daemon instance and may be reused after it restarts.
    owner: String,
    entries: HashMap<u32, (String, i32)>,
}

fn content(value: &str) -> String {
    value
        .replace('\0', "�")
        .replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
}

fn request(notice: &Notice) -> Result<Message, Failure> {
    let mut hints = PropMap::new();
    if notice.silent {
        hints.insert("suppress-sound".to_string(), Variant(Box::new(true)));
    }
    if notice.temporary {
        hints.insert("transient".to_string(), Variant(Box::new(true)));
    }
    let mut message =
        Message::new_method_call(SERVICE, PATH, SERVICE, "Notify").map_err(|_| ERROR)?;
    message.append_all((
        "Rocket.Chat Client",
        0u32,
        "rocketchat-client",
        notice.title.replace('\0', "�"),
        content(&notice.body),
        vec!["default", ""],
        hints,
        if notice.temporary {
            30000i32
        } else if notice.sticky {
            0
        } else {
            -1
        },
    ));
    Ok(message)
}

impl Active {
    fn show(&mut self, bus: &Connection, notice: Notice) -> ResultCode {
        let reply = bus
            .send_with_reply_and_block(request(&notice)?, Duration::from_secs(3))
            .map_err(|_| ERROR)?;
        let owner = reply.sender().ok_or(ERROR)?.to_string();
        let id = reply.read1::<u32>().map_err(|_| ERROR)?;
        if id == 0 {
            return Err(ERROR);
        }
        if owner != self.owner {
            self.entries.clear();
            self.owner = owner;
        }
        self.entries.insert(id, (notice.account, notice.id));
        Ok(())
    }

    fn close(&mut self, bus: &Connection, account: &str, ids: Option<Vec<i32>>) -> ResultCode {
        let mut failed = false;
        self.entries.retain(|&id, (key, local)| {
            if key != account || ids.as_ref().is_some_and(|list| !list.contains(local)) {
                return true;
            }
            let sent = Message::new_method_call(&self.owner, PATH, SERVICE, "CloseNotification")
                .map(|message| message.append1(id))
                .is_ok_and(|mut message| {
                    message.set_no_reply(true);
                    bus.channel().send(message).is_ok()
                });
            failed |= !sent;
            !sent
        });
        bus.channel().flush();
        if failed {
            return Err(ERROR);
        }
        Ok(())
    }

    fn signal(&mut self, message: Message, callback: &Callback) {
        if message.msg_type() != dbus::MessageType::Signal
            || message.path().as_deref() != Some(PATH)
            || message.interface().as_deref() != Some(SERVICE)
            || message.sender().as_deref() != Some(&self.owner)
        {
            return;
        }
        let Some(id) = message.get1::<u32>() else {
            return;
        };
        match message.member().as_deref() {
            Some("NotificationClosed") => {
                self.entries.remove(&id);
            }
            Some("ActionInvoked") if message.get2::<u32, &str>().1 == Some("default") => {
                let Some((account, local)) = self.entries.get(&id) else {
                    return;
                };
                if let Ok(guard) = callback.lock() {
                    if let Some(channel) = guard.as_ref() {
                        let _ =
                            channel.send(serde_json::json!({ "id": local, "account": account }));
                    }
                }
            }
            _ => {}
        }
    }
}

fn connect() -> Result<Connection, Failure> {
    let bus = Connection::new_session().map_err(|_| ERROR)?;
    for signal in ["ActionInvoked", "NotificationClosed"] {
        bus.add_match_no_cb(&MatchRule::new_signal(SERVICE, signal).match_str())
            .map_err(|_| ERROR)?;
    }
    Ok(bus)
}

fn deliver(receive: mpsc::Receiver<Request>, callback: Callback) {
    while let Ok((action, reply)) = receive.recv() {
        let Action::Show(notice) = action else {
            let _ = reply.send(Ok(()));
            continue;
        };
        let Ok(bus) = connect() else {
            let _ = reply.send(Err(ERROR));
            continue;
        };
        let mut active = Active::default();
        let _ = reply.send(active.show(&bus, notice));
        while !active.entries.is_empty() && bus.channel().is_connected() {
            let timeout = match receive.try_recv() {
                Ok((action, reply)) => {
                    let result = match action {
                        Action::Show(notice) => active.show(&bus, notice),
                        Action::Close(account, ids) => active.close(&bus, &account, ids),
                    };
                    let _ = reply.send(result);
                    Duration::ZERO
                }
                Err(mpsc::TryRecvError::Disconnected) => return,
                Err(mpsc::TryRecvError::Empty) => Duration::from_millis(75),
            };
            if active.entries.is_empty() {
                break;
            }
            match bus.channel().blocking_pop_message(timeout) {
                Ok(Some(message)) => active.signal(message, &callback),
                Ok(None) => (),
                Err(_) => break,
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use dbus::arg::prop_cast;

    type Payload = (
        String,
        u32,
        String,
        String,
        String,
        Vec<String>,
        PropMap,
        i32,
    );

    #[test]
    fn notification_preserves_privacy_and_limits_transient_lifetime() {
        let mut notice = Notice {
            account: "ab".repeat(32),
            id: 21,
            title: "Test\0room".into(),
            body: "<a href='test'>&</a>".into(),
            silent: true,
            sticky: true,
            temporary: false,
        };
        let payload = |n: &Notice| request(n).unwrap().read_all::<Payload>().unwrap();
        let (_, _, _, title, body, actions, hints, timeout) = payload(&notice);
        assert_eq!(title, "Test�room");
        assert_eq!(body, "&lt;a href='test'&gt;&amp;&lt;/a&gt;");
        assert_eq!(actions, ["default", ""]);
        assert_eq!(prop_cast::<bool>(&hints, "suppress-sound"), Some(&true));
        assert_eq!(timeout, 0);
        notice.temporary = true;
        let transient = payload(&notice);
        assert_eq!(prop_cast::<bool>(&transient.6, "transient"), Some(&true));
        assert_eq!(transient.7, 30000);
        notice.sticky = false;
        notice.temporary = false;
        notice.silent = false;
        assert_eq!(payload(&notice).7, -1);
        assert!(payload(&notice).6.is_empty());
    }

    #[test]
    fn validates_local_account_keys() {
        assert!(valid_account(&"0f".repeat(32)));
        assert!(!valid_account(&"0F".repeat(32)));
        assert!(!valid_account("x"));
    }
}
