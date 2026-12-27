#[cfg(target_os = "linux")]
mod linux;
#[cfg(target_os = "linux")]
use linux::locked;

#[tauri::command]
pub async fn session_locked() -> Option<bool> {
    tauri::async_runtime::spawn_blocking(locked)
        .await
        .ok()
        .flatten()
}

#[cfg(any(test, target_os = "macos"))]
fn quartz_locked(
    screen: Option<bool>,
    console: Option<bool>,
    logged_in: Option<bool>,
) -> Option<bool> {
    match (screen, console, logged_in) {
        (Some(true), _, _) | (_, Some(false), _) | (_, _, Some(false)) => Some(true),
        (Some(false), _, _) | (None, Some(true), Some(true)) => Some(false),
        _ => None,
    }
}

#[cfg(target_os = "macos")]
fn locked() -> Option<bool> {
    use objc2_core_foundation::{CFBoolean, CFString, CFType};
    use objc2_core_graphics::CGSessionCopyCurrentDictionary;

    let session = CGSessionCopyCurrentDictionary()?;
    // Quartz returns a CFString-keyed dictionary of CFType values. Check the actual type of each value.
    let fields = unsafe { session.cast_unchecked::<CFString, CFType>() };
    let flag = |name| {
        let value = fields.get(&CFString::from_str(name))?;
        Some(value.downcast_ref::<CFBoolean>()?.value())
    };
    quartz_locked(
        flag("CGSSessionScreenIsLocked"),
        flag("kCGSSessionOnConsoleKey"),
        flag("kCGSSessionLoginDoneKey"),
    )
}

#[cfg(windows)]
fn locked() -> Option<bool> {
    use std::mem::size_of;
    use std::ptr::null_mut;
    use windows_sys::Win32::System::RemoteDesktop::{
        WTSActive, WTSFreeMemory, WTSQuerySessionInformationW, WTSSessionInfoEx, WTSINFOEXW,
        WTS_CURRENT_SERVER_HANDLE, WTS_CURRENT_SESSION, WTS_SESSIONSTATE_UNLOCK,
    };
    let mut buffer = null_mut();
    let mut length = 0;
    // WTS owns the result and requires WTSFreeMemory for each successful query.
    // Read only the state of this process's session. No account data crosses the IPC boundary.
    unsafe {
        if WTSQuerySessionInformationW(
            WTS_CURRENT_SERVER_HANDLE,
            WTS_CURRENT_SESSION,
            WTSSessionInfoEx,
            &mut buffer,
            &mut length,
        ) == 0
            || buffer.is_null()
        {
            return None;
        }
        let info = buffer.cast::<WTSINFOEXW>();
        let locked = if length as usize >= size_of::<WTSINFOEXW>() && (*info).Level == 1 {
            let session = &(*info).Data.WTSInfoExLevel1;
            Some(
                session.SessionState != WTSActive
                    || session.SessionFlags as u32 != WTS_SESSIONSTATE_UNLOCK,
            )
        } else {
            None
        };
        WTSFreeMemory(buffer.cast());
        locked
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn quartz_checks_console_ownership_and_handles_missing_session_fields() {
        assert_eq!(
            quartz_locked(Some(true), Some(true), Some(true)),
            Some(true)
        );
        assert_eq!(
            quartz_locked(Some(false), Some(false), Some(true)),
            Some(true)
        );
        assert_eq!(quartz_locked(None, Some(true), Some(false)), Some(true));
        assert_eq!(quartz_locked(None, Some(true), Some(true)), Some(false));
        assert_eq!(quartz_locked(None, None, None), None);
    }
}
