//! Launch at login through macOS itself, so it shows up in System Settings and
//! keeps working when the app is moved. The system is the only record of it.

use objc2_foundation::NSProcessInfo;
use objc2_service_management::{SMAppService, SMAppServiceStatus};

/// "on", "off", or "blocked" when the user turned it off in System Settings.
pub fn status() -> &'static str {
    // SAFETY: plain query, no preconditions
    match unsafe { SMAppService::mainAppService().status() } {
        SMAppServiceStatus::Enabled => "on",
        SMAppServiceStatus::RequiresApproval => "blocked",
        _ => "off",
    }
}

pub fn set(enabled: bool) -> Result<(), String> {
    if enabled == (status() == "on") {
        return Ok(());
    }
    // SAFETY: both calls only touch this app's own login item
    unsafe {
        let service = SMAppService::mainAppService();
        if enabled { service.registerAndReturnError() } else { service.unregisterAndReturnError() }
    }
    .map_err(|error| format!("macOS không cho thay đổi: {}", error.localizedDescription()))
}

/// Whether a launch now is most likely macOS opening login items.
pub fn started_by_system() -> bool {
    status() == "on" && NSProcessInfo::processInfo().systemUptime() < 180.0
}
