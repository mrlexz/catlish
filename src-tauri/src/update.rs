//! New versions: ask GitHub whether there is one, and install it when the user says so.
//! Only packages signed with the key behind `pubkey` in tauri.conf.json are accepted.

use std::{sync::Mutex, thread, time::Duration};

use chrono::TimeDelta;
use tauri::{async_runtime, AppHandle, Manager};
use tauri_plugin_updater::{Update, UpdaterExt};

use crate::{lock, now};

const ANSWER_WITHIN: Duration = Duration::from_secs(20);
const DOWNLOAD_WITHIN: Duration = Duration::from_secs(15 * 60);
/// thread::sleep may stop while the computer sleeps, hence short naps.
const NAP: Duration = Duration::from_secs(5 * 60);

/// The new version that was found, if any.
#[derive(Default)]
pub struct Found(Mutex<Option<Update>>);

impl Found {
    pub fn version(&self) -> Option<String> {
        lock(&self.0).as_ref().map(|update| update.version.clone())
    }
}

/// Look for a new version now. Returns its number, or None if this is the newest.
pub async fn check(app: &AppHandle) -> Result<Option<String>, String> {
    let failed = |error: tauri_plugin_updater::Error| {
        eprintln!("could not look for a new version: {error}");
        "Không hỏi được bản mới. Kiểm tra mạng rồi thử lại.".to_string()
    };
    let updater = app.updater_builder().timeout(ANSWER_WITHIN).build().map_err(failed)?;
    let update = updater.check().await.map_err(failed)?;
    let found = app.state::<Found>();
    *lock(&found.0) = update;
    Ok(found.version())
}

/// Look once a day, or again soon when there was no answer (no Wi-Fi yet after
/// starting the computer); `changed` runs when that turned up another version than before.
pub fn keep_looking(app: AppHandle, changed: impl Fn(&AppHandle) + Send + 'static) {
    thread::spawn(move || {
        let mut next = now();
        loop {
            if now() >= next {
                let before = app.state::<Found>().version();
                let checked = async_runtime::block_on(check(&app));
                next = now() + if checked.is_ok() { TimeDelta::days(1) } else { TimeDelta::minutes(15) };
                if checked.is_ok_and(|version| version != before) {
                    changed(&app);
                }
            }
            thread::sleep(NAP);
        }
    });
}

/// Download, check the signature and install. On Windows this ends the app and
/// the installer opens it again; on a Mac the caller has to restart it.
pub async fn install(app: &AppHandle, progress: impl Fn(u64)) -> Result<(), String> {
    let found = lock(&app.state::<Found>().0).clone();
    let mut update = found.ok_or("Bạn đang dùng bản mới nhất.")?;
    update.timeout = Some(DOWNLOAD_WITHIN);
    let (mut got, mut shown) = (0, 0);
    let part = |bytes: usize, total: Option<u64>| {
        got += bytes as u64;
        let percent = total.filter(|total| *total > 0).map_or(0, |total| (100 * got / total).min(100));
        if percent > shown {
            shown = percent;
            progress(percent);
        }
    };
    update.download_and_install(part, || {}).await.map_err(|error| {
        eprintln!("could not update: {error}");
        "Không cập nhật được. Thử lại, hoặc tải bản mới ở mrlexz.github.io/catlish.".to_string()
    })
}
