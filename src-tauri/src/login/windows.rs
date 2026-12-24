//! Launch at sign-in through the user's own Run key. It shows up under Startup
//! apps in Settings and Task Manager, and uninstalling Catlish removes it.

use std::{env, io::ErrorKind};

use winreg::{enums::HKEY_CURRENT_USER, RegKey, RegValue};

const RUN: &str = r"Software\Microsoft\Windows\CurrentVersion\Run";
/// Where Windows notes what the user switched off in Settings or Task Manager.
const APPROVED: &str = r"Software\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\Run";
/// Has to be the product name: that is the entry the uninstaller deletes.
const NAME: &str = "Catlish";
const FLAG: &str = "--login";

/// "on", "off", or "blocked" when the user turned it off in Windows itself.
pub fn status() -> &'static str {
    let user = RegKey::predef(HKEY_CURRENT_USER);
    if user.open_subkey(RUN).and_then(|key| key.get_value::<String, _>(NAME)).is_err() {
        return "off";
    }
    let approved: Result<RegValue, _> = user.open_subkey(APPROVED).and_then(|key| key.get_raw_value(NAME));
    // The first byte is even while the entry is allowed to start
    match approved {
        Ok(value) if value.bytes.first().is_some_and(|byte| byte % 2 == 1) => "blocked",
        _ => "on",
    }
}

pub fn set(enabled: bool) -> Result<(), String> {
    let change = || {
        let (key, _) = RegKey::predef(HKEY_CURRENT_USER).create_subkey(RUN)?;
        if enabled {
            key.set_value(NAME, &format!("\"{}\" {FLAG}", env::current_exe()?.display()))
        } else {
            match key.delete_value(NAME) {
                Err(error) if error.kind() != ErrorKind::NotFound => Err(error),
                _ => Ok(()),
            }
        }
    };
    change().map_err(|error: std::io::Error| format!("Windows không cho thay đổi: {error}"))
}

/// Whether Windows opened the app at sign-in, rather than the user.
pub fn started_by_system() -> bool {
    env::args().any(|arg| arg == FLAG)
}
