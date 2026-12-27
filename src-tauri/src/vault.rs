#[cfg(target_os = "android")]
use crate::device::Device;
use crate::net::Failure;

#[cfg(not(target_os = "android"))]
fn entry(slot: &str) -> Result<keyring::Entry, Failure> {
    if slot.len() != 64 || !slot.bytes().all(|c| c.is_ascii_hexdigit()) {
        return Err("invalid-slot");
    }
    keyring::Entry::new("org.rcclient.chat", slot).map_err(|_| "vault-unavailable")
}

#[cfg(not(target_os = "android"))]
#[tauri::command]
pub async fn vault_read(slot: String) -> Result<Option<String>, Failure> {
    tauri::async_runtime::spawn_blocking(move || match entry(&slot)?.get_password() {
        Ok(value) => Ok(Some(value)),
        Err(keyring::Error::NoEntry) => Ok(None),
        Err(_) => Err("vault-unavailable"),
    })
    .await
    .map_err(|_| "vault-unavailable")?
}

#[cfg(not(target_os = "android"))]
#[tauri::command]
pub async fn vault_write(slot: String, value: Option<String>) -> Result<(), Failure> {
    tauri::async_runtime::spawn_blocking(move || {
        let entry = entry(&slot)?;
        match value {
            Some(text) => entry.set_password(&text).map_err(|_| "vault-unavailable"),
            None => match entry.delete_credential() {
                Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
                Err(_) => Err("vault-unavailable"),
            },
        }
    })
    .await
    .map_err(|_| "vault-unavailable")?
}

#[cfg(target_os = "android")]
#[tauri::command]
pub async fn vault_read(device: Device<'_>, slot: String) -> Result<Option<String>, Failure> {
    device.read(&slot).await
}

#[cfg(target_os = "android")]
#[tauri::command]
pub async fn vault_write(
    device: Device<'_>,
    slot: String,
    value: Option<String>,
) -> Result<(), Failure> {
    device.write(&slot, value).await
}
