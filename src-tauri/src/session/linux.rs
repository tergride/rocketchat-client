use dbus::blocking::{stdintf::org_freedesktop_dbus::Properties, Connection};
use std::time::Duration;

const TIMEOUT: Duration = Duration::from_millis(180);
const SCREENSAVERS: &[(&str, &str)] = &[
    (
        "org.freedesktop.ScreenSaver",
        "/org/freedesktop/ScreenSaver",
    ),
    ("org.freedesktop.ScreenSaver", "/ScreenSaver"),
    ("org.gnome.ScreenSaver", "/org/gnome/ScreenSaver"),
    ("org.cinnamon.ScreenSaver", "/org/cinnamon/ScreenSaver"),
    ("org.mate.ScreenSaver", "/org/mate/ScreenSaver"),
    ("org.xfce.ScreenSaver", "/org/xfce/ScreenSaver"),
];

fn screensaver(bus: &Connection, service: &str, path: &str) -> Option<bool> {
    let owner = bus.with_proxy("org.freedesktop.DBus", "/org/freedesktop/DBus", TIMEOUT);
    // A status query must not start a screen locker that the user isn't running.
    let (active,): (bool,) = owner
        .method_call("org.freedesktop.DBus", "NameHasOwner", (service,))
        .ok()?;
    if !active {
        return None;
    }
    let proxy = bus.with_proxy(service, path, TIMEOUT);
    let (locked,): (bool,) = proxy.method_call(service, "GetActive", ()).ok()?;
    Some(locked)
}

fn logind() -> Option<bool> {
    let bus = Connection::new_system().ok()?;
    let interface = "org.freedesktop.login1.Session";
    for path in [
        "/org/freedesktop/login1/session/self",
        "/org/freedesktop/login1/session/auto",
    ] {
        let session = bus.with_proxy("org.freedesktop.login1", path, TIMEOUT);
        match session.get::<bool>(interface, "Active") {
            Ok(false) => return Some(true),
            Ok(true) => return session.get(interface, "LockedHint").ok(),
            Err(_) => continue,
        }
    }
    None
}

pub(super) fn locked() -> Option<bool> {
    let saver = Connection::new_session().ok().and_then(|bus| {
        SCREENSAVERS
            .iter()
            .find_map(|(name, path)| screensaver(&bus, name, path))
    });
    if saver == Some(true) {
        return saver;
    }
    match logind() {
        Some(true) => Some(true),
        other => saver.or(other),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use dbus::{
        channel::{MatchingReceiver, Sender},
        message::MatchRule,
    };
    use std::{sync::mpsc, thread};

    #[test]
    #[ignore = "requires an isolated session bus via dbus-run-session"]
    fn screensaver_reads_boolean_and_handles_unavailable_service() {
        let (ready, wait) = mpsc::channel();
        let name = "org.rcclient.TestScreenSaver";
        let server = thread::spawn(move || {
            let bus = Connection::new_session().unwrap();
            let mut active = true;
            bus.start_receive(
                MatchRule::new_method_call()
                    .with_interface(name)
                    .with_member("GetActive"),
                Box::new(move |message, connection| {
                    connection
                        .send(message.method_return().append1(active))
                        .unwrap();
                    active = false;
                    true
                }),
            );
            bus.request_name(name, false, false, true).unwrap();
            ready.send(()).unwrap();
            for _ in 0..10 {
                bus.process(Duration::from_millis(60)).unwrap();
            }
        });
        wait.recv_timeout(Duration::from_secs(3)).unwrap();
        let client = Connection::new_session().unwrap();
        assert_eq!(screensaver(&client, name, "/ScreenSaver"), Some(true));
        assert_eq!(screensaver(&client, name, "/ScreenSaver"), Some(false));
        server.join().unwrap();
        assert_eq!(screensaver(&client, name, "/ScreenSaver"), None);
    }
}
