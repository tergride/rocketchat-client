use super::identity;
use block2::{DynBlock, RcBlock};
use objc2::rc::Retained;
use objc2::runtime::{Bool, ProtocolObject};
use objc2::{define_class, msg_send, AnyThread, DefinedClass};
use objc2_foundation::{NSArray, NSBundle, NSError, NSObject, NSObjectProtocol, NSString};
use objc2_user_notifications::{
    UNAuthorizationOptions as Authorization, UNAuthorizationStatus as Status,
    UNMutableNotificationContent, UNNotification, UNNotificationDefaultActionIdentifier,
    UNNotificationPresentationOptions as Presentation, UNNotificationRequest as Request,
    UNNotificationResponse, UNNotificationSettings, UNNotificationSound,
    UNUserNotificationCenter as Center, UNUserNotificationCenterDelegate,
};
use std::cell::OnceCell;
use std::ptr::NonNull;
use tokio::sync::mpsc::unbounded_channel;

type Tap = Box<dyn Fn(String, i32) + Send + Sync>;

define_class!(
    // SAFETY: NSObject has no subclassing requirements. Delegate callbacks may run on any queue.
    #[unsafe(super = NSObject)]
    #[name = "RCClientNotificationDelegate"]
    #[ivars = Tap]
    struct Delegate;

    unsafe impl NSObjectProtocol for Delegate {}

    // SAFETY: Both signatures match UNUserNotificationCenterDelegate. Each completion runs exactly once.
    unsafe impl UNUserNotificationCenterDelegate for Delegate {
        #[unsafe(method(userNotificationCenter:willPresentNotification:withCompletionHandler:))]
        fn present(&self, _: &Center, _: &UNNotification, done: &DynBlock<dyn Fn(Presentation)>) {
            let display = if objc2::available!(macos = 11.0) {
                Presentation::List | Presentation::Banner
            } else {
                #[allow(deprecated)]
                Presentation::Alert
            };
            done.call((display | Presentation::Sound,));
        }

        #[unsafe(method(userNotificationCenter:didReceiveNotificationResponse:withCompletionHandler:))]
        fn clicked(&self, _: &Center, reply: &UNNotificationResponse, done: &DynBlock<dyn Fn()>) {
            // SAFETY: This immutable identifier is defined for the lifetime of the framework.
            if &*reply.actionIdentifier() == unsafe { UNNotificationDefaultActionIdentifier } {
                let key = reply.notification().request().identifier().to_string();
                if let Some((account, id)) = identity::parse(&key) {
                    self.ivars()(account.to_owned(), id);
                }
            }
            done.call(());
        }
    }
);

fn center() -> Option<Retained<Center>> {
    // UserNotifications requires an application bundle. The bare development binary has none.
    NSBundle::mainBundle()
        .bundleIdentifier()
        .map(|_| Center::currentNotificationCenter())
}

pub fn install(tap: Tap) {
    // The center keeps a weak delegate. The application thread keeps it alive until shutdown.
    thread_local! { static INSTALLED: OnceCell<Retained<Delegate>> = const { OnceCell::new() }; }
    if let Some(center) = center() {
        INSTALLED.with(|cell| {
            cell.get_or_init(|| {
                let this = Delegate::alloc().set_ivars(tap);
                // SAFETY: The receiver is newly allocated and the initializer is NSObject's init.
                let delegate: Retained<Delegate> = unsafe { msg_send![super(this), init] };
                center.setDelegate(Some(ProtocolObject::from_ref(&*delegate)));
                delegate
            });
        });
    }
}

pub async fn permission(request: bool) -> bool {
    let (tx, mut rx) = unbounded_channel();
    {
        let Some(center) = center() else { return false };
        if request {
            let completion = RcBlock::new(move |allowed: Bool, error: *mut NSError| {
                let _ = tx.send(error.is_null() && allowed.as_bool());
            });
            center.requestAuthorizationWithOptions_completionHandler(
                Authorization::Alert | Authorization::Sound,
                &completion,
            );
        } else {
            let completion = RcBlock::new(move |settings: NonNull<UNNotificationSettings>| {
                // SAFETY: The notification settings are only borrowed for the system callback.
                let status = unsafe { settings.as_ref() }.authorizationStatus();
                let _ = tx.send(matches!(status, Status::Authorized | Status::Provisional));
            });
            center.getNotificationSettingsWithCompletionHandler(&completion);
        }
    }
    rx.recv().await.unwrap_or(false)
}

pub async fn show(account: &str, id: i32, title: &str, body: &str, silent: bool) -> bool {
    let (tx, mut rx) = unbounded_channel();
    {
        let (Some(center), Some(key)) = (center(), identity::identifier(account, id)) else {
            return false;
        };
        let content = UNMutableNotificationContent::new();
        content.setTitle(&NSString::from_str(title));
        content.setBody(&NSString::from_str(body));
        content.setThreadIdentifier(&NSString::from_str(account));
        if !silent {
            content.setSound(Some(&UNNotificationSound::defaultSound()));
        }
        let notification = Request::requestWithIdentifier_content_trigger(
            &NSString::from_str(&key),
            &content,
            None,
        );
        let completion = RcBlock::new(move |error: *mut NSError| {
            let _ = tx.send(error.is_null());
        });
        center.addNotificationRequest_withCompletionHandler(&notification, Some(&completion));
    }
    rx.recv().await.unwrap_or(false)
}

fn remove(keys: Vec<Retained<NSString>>) {
    if keys.is_empty() {
        return;
    }
    if let Some(center) = center() {
        let keys = NSArray::from_retained_slice(&keys);
        center.removePendingNotificationRequestsWithIdentifiers(&keys);
        center.removeDeliveredNotificationsWithIdentifiers(&keys);
    }
}

pub async fn clear(account: String, ids: Option<Vec<i32>>) -> bool {
    if !identity::valid(&account) {
        return false;
    }
    if let Some(ids) = ids {
        let Some(keys) = ids
            .into_iter()
            .map(|id| identity::identifier(&account, id).map(|key| NSString::from_str(&key)))
            .collect::<Option<Vec<_>>>()
        else {
            return false;
        };
        remove(keys);
        return true;
    }

    let (tx, mut rx) = unbounded_channel();
    {
        let Some(center) = center() else { return true };
        let sender = tx.clone();
        let pending_account = account.clone();
        let pending = RcBlock::new(move |list: NonNull<NSArray<Request>>| {
            // SAFETY: The system supplies this immutable array for the duration of the callback.
            let items = unsafe { list.as_ref() };
            remove(
                items
                    .iter()
                    .map(|item| item.identifier())
                    .filter(|key| {
                        identity::parse(&key.to_string())
                            .is_some_and(|(key, _)| key == pending_account)
                    })
                    .collect(),
            );
            let _ = sender.send(());
        });
        center.getPendingNotificationRequestsWithCompletionHandler(&pending);
        let delivered = RcBlock::new(move |list: NonNull<NSArray<UNNotification>>| {
            // SAFETY: The system supplies this immutable array for the duration of the callback.
            let items = unsafe { list.as_ref() };
            remove(
                items
                    .iter()
                    .map(|item| item.request().identifier())
                    .filter(|key| {
                        identity::parse(&key.to_string()).is_some_and(|(key, _)| key == account)
                    })
                    .collect(),
            );
            let _ = tx.send(());
        });
        center.getDeliveredNotificationsWithCompletionHandler(&delivered);
    }
    rx.recv().await.is_some() && rx.recv().await.is_some()
}
