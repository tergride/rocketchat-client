use std::mem::size_of;
use std::ptr::null_mut;
use windows_sys::Win32::System::RemoteDesktop::{
    WTSActive, WTSFreeMemory, WTSQuerySessionInformationW, WTSSessionInfoEx, WTSINFOEXW,
    WTS_CURRENT_SERVER_HANDLE, WTS_CURRENT_SESSION, WTS_SESSIONSTATE_UNLOCK,
};

#[tauri::command]
pub fn session_locked() -> Option<bool> {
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
