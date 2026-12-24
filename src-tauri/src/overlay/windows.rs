//! The transparent strip the character walks on, for Windows.
//!
//! An ordinary Tauri window will do here: it never becomes the active window,
//! so it does not steal the keyboard from whatever the user is typing in.
//! Everything is created per visit and destroyed afterwards.

use std::{
    sync::{Mutex, MutexGuard},
    thread,
    time::Duration,
};

use serde::Deserialize;
use tauri::{AppHandle, Manager, Monitor, PhysicalPosition, PhysicalSize, WebviewUrl, WebviewWindow, WebviewWindowBuilder};

const LABEL: &str = "cat";
const HEIGHT: f64 = 500.0;
const HOVER_POLL: Duration = Duration::from_millis(40);

/// Rectangle in CSS pixels from the top left of the overlay.
#[derive(Clone, Copy, Deserialize)]
pub struct Area {
    x: f64,
    y: f64,
    width: f64,
    height: f64,
}

static CARD: Mutex<Option<Area>> = Mutex::new(None);
/// Held while a strip is made, so that two visits at once cannot both make one.
static CREATING: Mutex<()> = Mutex::new(());

fn lock<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
    mutex.lock().unwrap_or_else(|poisoned| poisoned.into_inner())
}

pub fn is_open(app: &AppHandle) -> bool {
    app.get_webview_window(LABEL).is_some()
}

/// Send the character in with a card (JSON). Does nothing if it is already on screen.
pub fn open(app: &AppHandle, card: String) {
    let app = app.clone();
    // WebView2 deadlocks when a window is made from inside a command or a menu event
    thread::spawn(move || {
        let _creating = lock(&CREATING);
        if is_open(&app) {
            return;
        }
        *lock(&CARD) = None;
        if let Err(error) = create(&app, &card) {
            eprintln!("could not show the character: {error}");
            close(&app);
        }
    });
}

pub fn close(app: &AppHandle) {
    *lock(&CARD) = None;
    if let Some(window) = app.get_webview_window(LABEL) {
        let _ = window.destroy();
    }
}

fn create(app: &AppHandle, card: &str) -> tauri::Result<()> {
    let Some(monitor) = monitor_under_pointer(app)? else {
        return Ok(());
    };
    let window = WebviewWindowBuilder::new(app, LABEL, WebviewUrl::App("overlay.html".into()))
        .initialization_script(format!("window.CATLISH_CARD = {card};"))
        .title("Catlish")
        .transparent(true)
        .decorations(false)
        .shadow(false)
        .resizable(false)
        .always_on_top(true)
        .skip_taskbar(true)
        .focused(false)
        .focusable(false)
        .visible(false)
        .build()?;
    window.set_ignore_cursor_events(true)?;

    // Full width of the screen, sitting on top of the taskbar
    let (full, usable) = (monitor.size(), monitor.work_area());
    let height = ((HEIGHT * monitor.scale_factor()) as u32).min(usable.size.height);
    let bottom = usable.position.y + usable.size.height as i32;
    // Moving to a screen with another scale resizes the window, so the size comes second
    window.set_position(PhysicalPosition::new(monitor.position().x, bottom - height as i32))?;
    window.set_size(PhysicalSize::new(full.width, height))?;
    window.show()
}

fn monitor_under_pointer(app: &AppHandle) -> tauri::Result<Option<Monitor>> {
    let mouse = app.cursor_position()?;
    match app.monitor_from_point(mouse.x, mouse.y)? {
        Some(monitor) => Ok(Some(monitor)),
        None => app.primary_monitor(),
    }
}

/// The strip lets every click through except inside the card. Windows can only
/// switch that for a whole window, so follow the pointer while a card is up.
pub fn set_card_area(app: &AppHandle, area: Option<Area>) {
    let Some(window) = app.get_webview_window(LABEL) else {
        return;
    };
    let had_card = std::mem::replace(&mut *lock(&CARD), area).is_some();
    if area.is_some() && !had_card {
        thread::spawn(move || follow_pointer(window));
    }
}

fn follow_pointer(window: WebviewWindow) {
    let mut ignoring = true;
    loop {
        let card = *lock(&CARD);
        // An error means that the strip is gone
        let ignore = match card.map(|card| pointer_inside(&window, card)) {
            Some(Ok(inside)) => !inside,
            Some(Err(_)) => return,
            None => true,
        };
        if ignore != ignoring && window.set_ignore_cursor_events(ignore).is_err() {
            return;
        }
        ignoring = ignore;
        if card.is_none() {
            return;
        }
        thread::sleep(HOVER_POLL);
    }
}

fn pointer_inside(window: &WebviewWindow, card: Area) -> tauri::Result<bool> {
    let (mouse, corner, scale) = (window.cursor_position()?, window.outer_position()?, window.scale_factor()?);
    let x = (mouse.x - corner.x as f64) / scale - card.x;
    let y = (mouse.y - corner.y as f64) / scale - card.y;
    Ok((0.0..card.width).contains(&x) && (0.0..card.height).contains(&y))
}
