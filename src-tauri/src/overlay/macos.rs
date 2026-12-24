//! The transparent strip the cat walks on.
//!
//! Tauri creates the webview, but its ordinary window would activate Catlish on
//! every click and steal the keyboard from whatever the user is typing in. So
//! that window stays hidden and the webview is moved into a non-activating
//! NSPanel. Everything is created per visit and destroyed afterwards.

use std::{cell::RefCell, thread, time::Duration};

use objc2::{rc::Retained, MainThreadMarker, MainThreadOnly};
use objc2_app_kit::{
    NSAutoresizingMaskOptions, NSBackingStoreType, NSColor, NSEvent, NSPanel, NSScreen,
    NSStatusWindowLevel, NSView, NSWindowCollectionBehavior, NSWindowStyleMask,
};
use objc2_foundation::{NSPoint, NSRect, NSSize};
use serde::Deserialize;
use tauri::{AppHandle, Manager, WebviewUrl, WebviewWindowBuilder};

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

struct Overlay {
    panel: Retained<NSPanel>,
    card: Option<Area>,
}

thread_local! {
    // Only touched on the main thread, like all of AppKit
    static OVERLAY: RefCell<Option<Overlay>> = const { RefCell::new(None) };
}

pub fn is_open(app: &AppHandle) -> bool {
    app.get_webview_window(LABEL).is_some()
}

/// Send the cat in with a card (JSON). Does nothing if it is already on screen.
pub fn open(app: &AppHandle, card: String) {
    let handle = app.clone();
    let _ = app.run_on_main_thread(move || {
        if is_open(&handle) {
            return;
        }
        if let Err(error) = create(&handle, &card) {
            eprintln!("could not show the cat: {error}");
            teardown(&handle);
        }
    });
}

pub fn close(app: &AppHandle) {
    let handle = app.clone();
    let _ = app.run_on_main_thread(move || teardown(&handle));
}

/// Main thread only.
fn teardown(app: &AppHandle) {
    if let Some(overlay) = OVERLAY.take() {
        overlay.panel.orderOut(None);
        overlay.panel.close();
    }
    if let Some(window) = app.get_webview_window(LABEL) {
        let _ = window.destroy();
    }
}

fn create(app: &AppHandle, card: &str) -> tauri::Result<()> {
    let mtm = MainThreadMarker::new().expect("overlay must be created on the main thread");
    let Some(frame) = strip_frame(mtm) else {
        return Ok(());
    };

    let window = WebviewWindowBuilder::new(app, LABEL, WebviewUrl::App("overlay.html".into()))
        .initialization_script(format!("window.CATLISH_CARD = {card};"))
        .inner_size(frame.size.width, frame.size.height)
        .transparent(true)
        .decorations(false)
        .visible(false)
        .focused(false)
        .accept_first_mouse(true)
        .build()?;

    window.with_webview(move |webview| {
        let mtm = MainThreadMarker::new().expect("with_webview runs on the main thread");
        // SAFETY: on macOS `inner` is the live WKWebView, an NSView subclass
        let view = unsafe { &*webview.inner().cast::<NSView>() };
        let panel = make_panel(mtm, frame);
        if let Some(content) = panel.contentView() {
            view.setFrame(content.bounds());
            view.setAutoresizingMask(
                NSAutoresizingMaskOptions::ViewWidthSizable | NSAutoresizingMaskOptions::ViewHeightSizable,
            );
            content.addSubview(view);
        }
        panel.orderFrontRegardless();
        OVERLAY.set(Some(Overlay { panel, card: None }));
    })
}

/// Full width of the screen under the pointer, sitting on top of the Dock.
fn strip_frame(mtm: MainThreadMarker) -> Option<NSRect> {
    let mouse = NSEvent::mouseLocation();
    let screen = NSScreen::screens(mtm)
        .iter()
        .find(|s| contains(s.frame(), mouse))
        .or_else(|| NSScreen::mainScreen(mtm))?;
    let (full, usable) = (screen.frame(), screen.visibleFrame());
    Some(NSRect::new(
        NSPoint::new(full.origin.x, usable.origin.y),
        NSSize::new(full.size.width, HEIGHT.min(usable.size.height)),
    ))
}

fn make_panel(mtm: MainThreadMarker, frame: NSRect) -> Retained<NSPanel> {
    let panel = NSPanel::initWithContentRect_styleMask_backing_defer(
        NSPanel::alloc(mtm),
        frame,
        NSWindowStyleMask::Borderless | NSWindowStyleMask::NonactivatingPanel,
        NSBackingStoreType::Buffered,
        false,
    );
    // SAFETY: the Retained handle owns the panel, so AppKit must not release it on close
    unsafe { panel.setReleasedWhenClosed(false) };
    panel.setOpaque(false);
    panel.setBackgroundColor(Some(&NSColor::clearColor()));
    panel.setHasShadow(false);
    panel.setHidesOnDeactivate(false);
    panel.setIgnoresMouseEvents(true);
    panel.setLevel(NSStatusWindowLevel);
    panel.setCollectionBehavior(
        NSWindowCollectionBehavior::CanJoinAllSpaces
            | NSWindowCollectionBehavior::FullScreenAuxiliary
            | NSWindowCollectionBehavior::Stationary
            | NSWindowCollectionBehavior::IgnoresCycle,
    );
    panel
}

/// The panel lets every click through except inside the card. AppKit can only
/// switch that for a whole window, so follow the pointer while a card is up.
pub fn set_card_area(app: &AppHandle, area: Option<Area>) {
    let handle = app.clone();
    let _ = app.run_on_main_thread(move || {
        let had_card = OVERLAY.with_borrow_mut(|slot| {
            slot.as_mut().map(|overlay| {
                if area.is_none() {
                    overlay.panel.setIgnoresMouseEvents(true);
                }
                std::mem::replace(&mut overlay.card, area).is_some()
            })
        });
        if area.is_some() && had_card == Some(false) {
            thread::spawn(move || follow_pointer(handle));
        }
    });
}

fn follow_pointer(app: AppHandle) {
    loop {
        let (tx, rx) = std::sync::mpsc::channel();
        let sent = app.run_on_main_thread(move || {
            let _ = tx.send(OVERLAY.with_borrow(update_hit_area));
        });
        if sent.is_err() || !rx.recv().unwrap_or(false) {
            return;
        }
        thread::sleep(HOVER_POLL);
    }
}

/// Returns false once there is no card left to watch.
fn update_hit_area(slot: &Option<Overlay>) -> bool {
    let Some(Overlay { panel, card: Some(card) }) = slot else {
        return false;
    };
    let frame = panel.frame();
    let card = NSRect::new(
        NSPoint::new(
            frame.origin.x + card.x,
            frame.origin.y + frame.size.height - card.y - card.height,
        ),
        NSSize::new(card.width, card.height),
    );
    let ignore = !contains(card, NSEvent::mouseLocation());
    if panel.ignoresMouseEvents() != ignore {
        panel.setIgnoresMouseEvents(ignore);
    }
    true
}

fn contains(rect: NSRect, p: NSPoint) -> bool {
    p.x >= rect.origin.x
        && p.x < rect.origin.x + rect.size.width
        && p.y >= rect.origin.y
        && p.y < rect.origin.y + rect.size.height
}
