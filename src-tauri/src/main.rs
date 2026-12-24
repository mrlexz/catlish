// No console window next to the app on Windows
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

#[cfg(not(any(target_os = "macos", windows)))]
compile_error!("Catlish only supports macOS and Windows: the overlay is made for each of them.");

#[cfg_attr(target_os = "macos", path = "login/macos.rs")]
#[cfg_attr(windows, path = "login/windows.rs")]
mod login;
#[cfg_attr(target_os = "macos", path = "overlay/macos.rs")]
#[cfg_attr(windows, path = "overlay/windows.rs")]
mod overlay;
mod cloud;
mod study;
mod update;

use std::{
    sync::{Mutex, MutexGuard},
    thread,
    time::Duration,
};

use chrono::{Local, NaiveDateTime, NaiveTime, TimeDelta};
use rusqlite::Connection;
use serde_json::json;
use cloud::Cloud;
use study::{Card, Settings, Study};
use tauri::{
    menu::{CheckMenuItem, Menu, MenuItem, PredefinedMenuItem, Submenu},
    tray::TrayIconBuilder,
    AppHandle, Manager, RunEvent, State, WebviewUrl, WebviewWindowBuilder, Wry,
};
#[cfg(target_os = "macos")]
use tauri::{ActivationPolicy, TitleBarStyle};

/// thread::sleep may stop while the computer sleeps, so look at the clock often
/// instead of sleeping until the next visit.
const CLOCK_CHECK: Duration = Duration::from_secs(20);
/// Setting that holds the version being installed, to greet the user after it.
const UPDATED_TO: &str = "updated_to";
const SYNC_EVERY: Duration = Duration::from_secs(5 * 60);

struct App {
    study: Mutex<Study>,
    /// None in a build without a shared database.
    cloud: Option<Cloud>,
    /// The word on screen, until it is answered.
    current: Mutex<Option<String>>,
    visit_started: Mutex<NaiveDateTime>,
    /// From the call until the goodbye, also while the overlay is still being made.
    out: Mutex<bool>,
    /// The version that was just installed from inside the app.
    updated_to: Mutex<Option<String>>,
    menu: MenuItems,
}

struct MenuItems {
    topic: MenuItem<Wry>,
    today: MenuItem<Wry>,
    resume: MenuItem<Wry>,
    version: MenuItem<Wry>,
    call: MenuItem<Wry>,
    levels: Vec<CheckMenuItem<Wry>>,
}

fn now() -> NaiveDateTime {
    Local::now().naive_local()
}

fn lock<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
    mutex.lock().unwrap_or_else(|poisoned| poisoned.into_inner())
}

/// Bring the cat in with a card. `asked` means the user called it.
fn visit(app: &AppHandle, asked: bool) {
    let state: State<App> = app.state();
    if overlay::is_open(app) || is_out(app) {
        // A visit takes about a minute; one this old is stuck and would block all later ones
        if now() - *lock(&state.visit_started) > TimeDelta::minutes(5) {
            overlay::close(app);
            tell_home(app, false);
        }
        return;
    }
    let welcome = lock(&state.study).needs_welcome().unwrap_or(false);
    let card = if welcome { Some(json!({ "welcome": true })) } else { pick_card(&state, asked).map(|c| json!(c)) };
    if let Some(mut card) = card {
        card["host"] = host(lock(&state.study).settings());
        *lock(&state.visit_started) = now();
        tell_home(app, true);
        overlay::open(app, card.to_string());
    }
}

/// The character the pages have to show.
fn host(settings: &Settings) -> serde_json::Value {
    json!({ "character": settings.character, "name": settings.host_name(), "mood": settings.mood })
}

/// There is only one cat: while it is out on the desktop, its room is empty.
fn is_out(app: &AppHandle) -> bool {
    let state: State<App> = app.state();
    // Without an overlay after this long, it could not be made
    let opening = now() - *lock(&state.visit_started) < TimeDelta::seconds(10);
    let out = *lock(&state.out);
    out && (opening || overlay::is_open(app))
}

fn tell_home(app: &AppHandle, away: bool) {
    *lock(&app.state::<App>().out) = away;
    if let Some(home) = app.get_webview_window("home") {
        let _ = home.eval(format!("window.catAway && catAway({away})"));
    }
}

/// Choose the next card and remember it as the one being answered.
fn pick_card(state: &App, asked: bool) -> Option<Card> {
    let card = lock(&state.study).next_card(now(), asked).unwrap_or_else(|error| {
        eprintln!("could not choose a word: {error}");
        None
    });
    *lock(&state.current) = card.as_ref().map(|c| c.word.word.clone());
    card
}

fn refresh_menu(app: &AppHandle) {
    let state: State<App> = app.state();
    let now = now();
    // Release the lock before touching the menu, which waits for the main thread
    let (counts, paused, settings) = {
        let study = lock(&state.study);
        (study.today(now), study.paused_until(now), study.settings().clone())
    };
    let menu = &state.menu;
    let _ = menu.call.set_text(format!("Gọi {} ngay", settings.host_name()));
    let _ = menu.topic.set_text(format!("Chủ đề hôm nay: {}", settings.topic_of(now.date()).1));
    let paused = paused.unwrap_or(None);
    let _ = menu.resume.set_enabled(paused.is_some());
    if let Some(until) = paused {
        let until = if until.time() == NaiveTime::MIN { "hết hôm nay".into() } else { until.format("%H:%M").to_string() };
        let _ = menu.today.set_text(format!("Đang tạm dừng đến {until}"));
    } else if let Ok((new, reviews)) = counts {
        let _ = menu.today.set_text(format!("Hôm nay: {new} từ mới, {reviews} lượt ôn"));
    }
    let newer = app.state::<update::Found>().version();
    let _ = menu.version.set_enabled(newer.is_some());
    let _ = menu.version.set_text(match newer {
        Some(version) => format!("Có bản {version}, mở để cập nhật"),
        None => format!("Catlish {}", app.package_info().version),
    });
    for item in &menu.levels {
        let _ = item.set_checked(item.id().as_ref() == settings.level);
    }
}

fn set_level(app: &AppHandle, level: &str) -> Result<(), String> {
    let state: State<App> = app.state();
    let saved = {
        let mut study = lock(&state.study);
        let settings = Settings { level: level.into(), ..study.settings().clone() };
        study.save_settings(settings)
    };
    refresh_menu(app);
    saved
}

fn pause(app: &AppHandle, until: Option<NaiveDateTime>) {
    let state: State<App> = app.state();
    let saved = lock(&state.study).pause(until);
    if let Err(error) = saved {
        eprintln!("could not pause: {error}");
    }
    refresh_menu(app);
}

fn open_settings(app: &AppHandle) {
    open_window(app, "settings", "Cài đặt Catlish", (460.0, 790.0), false);
}

/// What the user gets from opening the app itself: the cat's room.
fn open_home(app: &AppHandle) {
    open_window(app, "home", "Catlish", (880.0, 580.0), true);
}

/// Show `<name>.html` in an ordinary window, or bring the open one forward.
/// `bare` lets the page run up behind the title bar on a Mac.
fn open_window(app: &AppHandle, name: &'static str, title: &'static str, size: (f64, f64), bare: bool) {
    #[cfg(target_os = "macos")]
    show_window(app, name, title, size, bare);
    // WebView2 deadlocks when a window is made from inside a command or a menu event
    #[cfg(windows)]
    {
        let app = app.clone();
        thread::spawn(move || show_window(&app, name, title, size, bare));
    }
}

fn show_window(app: &AppHandle, name: &str, title: &str, (width, height): (f64, f64), bare: bool) {
    // A small laptop screen may be lower than the window; the page scrolls then
    let room = app.primary_monitor().ok().flatten().map(|m| m.work_area().size.height as f64 / m.scale_factor() - 40.0);
    let window = match app.get_webview_window(name) {
        Some(window) => Ok(window),
        None => {
            let window = WebviewWindowBuilder::new(app, name, WebviewUrl::App(format!("{name}.html").into()))
                .title(title)
                .inner_size(width, room.map_or(height, |room| height.min(room)))
                .resizable(false)
                .maximizable(false);
            #[cfg(target_os = "macos")]
            let window = window
                .title_bar_style(if bare { TitleBarStyle::Overlay } else { TitleBarStyle::Visible })
                .hidden_title(bare);
            #[cfg(windows)]
            let _ = bare;
            window.build()
        }
    };
    match window {
        Ok(window) => {
            let _ = window.unminimize();
            let _ = window.show();
            let _ = window.set_focus();
        }
        Err(error) => eprintln!("could not open the {name} window: {error}"),
    }
}

#[tauri::command]
fn get_settings(app: AppHandle, state: State<App>) -> serde_json::Value {
    let account = account(&state);
    let study = lock(&state.study);
    json!({
        "settings": study.settings(),
        "topics": study.topics().map(|(id, name)| json!({ "id": id, "name": name })).collect::<Vec<_>>(),
        "login": login::status(),
        "account": account,
        "version": app.package_info().version.to_string(),
        "newVersion": app.state::<update::Found>().version(),
    })
}

#[tauri::command]
fn save_settings(app: AppHandle, state: State<App>, settings: Settings) -> Result<(), String> {
    let saved = lock(&state.study).save_settings(settings);
    refresh_menu(&app);
    if let Some(home) = app.get_webview_window("home") {
        let _ = home.eval("window.refresh && refresh()");
    }
    saved
}

#[tauri::command]
fn set_login(enabled: bool) -> Result<(), String> {
    login::set(enabled)
}

#[tauri::command]
fn get_home(app: AppHandle, state: State<App>) -> Result<serde_json::Value, String> {
    let account = account(&state);
    let study = lock(&state.study);
    let overview = study.overview(now()).map_err(|error| error.to_string())?;
    let words = study.flashcards(now()).map_err(|error| error.to_string())?;
    Ok(json!({ "overview": overview, "words": words, "host": host(study.settings()), "catAway": is_out(&app), "account": account,
        "newVersion": app.state::<update::Found>().version(), "updatedTo": *lock(&state.updated_to) }))
}

#[tauri::command]
async fn check_update(app: AppHandle) -> Result<Option<String>, String> {
    let version = update::check(&app).await?;
    refresh_menu(&app);
    Ok(version)
}

#[tauri::command]
async fn install_update(app: AppHandle) -> Result<(), String> {
    let note = |version: &str| {
        if let Err(error) = lock(&app.state::<App>().study).set_value(UPDATED_TO, version) {
            eprintln!("could not note the update: {error}");
        }
    };
    note(&app.state::<update::Found>().version().unwrap_or_default());
    let progress = |percent| ["home", "settings"].iter().for_each(|page| eval(&app, page, &format!("window.updating && updating({percent})")));
    update::install(&app, progress).await.inspect_err(|_| note(""))?;
    app.restart()
}

/* The shared database. These commands wait for the network, so they run off the main thread. */

fn cloud(state: &App) -> Result<&Cloud, String> {
    state.cloud.as_ref().ok_or_else(|| "Bản này chưa có dữ liệu chung.".into())
}

fn account(state: &App) -> serde_json::Value {
    state.cloud.as_ref().map_or(json!({ "available": false }), |cloud| cloud.status(&state.study))
}

/// Exchange progress and show what is new in the open windows.
fn sync(app: &AppHandle) -> Result<(), String> {
    let state: State<App> = app.state();
    let Some(cloud) = &state.cloud else { return Ok(()) };
    let result = cloud.sync(&state.study);
    if let Ok(true) = result {
        topics_changed(app);
        eval(app, "home", "window.refresh && refresh()");
    }
    // Always, as it shows the time of the last exchange
    eval(app, "settings", "window.loadAccount && loadAccount()");
    result.map(drop)
}

fn eval(app: &AppHandle, window: &str, script: &str) {
    if let Some(window) = app.get_webview_window(window) {
        let _ = window.eval(script);
    }
}

#[tauri::command(async)]
fn send_code(state: State<App>, email: &str) -> Result<(), String> {
    cloud(&state)?.send_code(email)
}

#[tauri::command(async)]
fn sign_in(app: AppHandle, state: State<App>, email: &str, code: &str) -> Result<(), String> {
    cloud(&state)?.sign_in(&state.study, email, code)?;
    let synced = sync(&app);
    // Another account may have brought other progress, even if the exchange failed
    refresh_menu(&app);
    eval(&app, "home", "window.refresh && refresh()");
    synced
}

#[tauri::command(async)]
fn sign_out(app: AppHandle, state: State<App>) -> Result<(), String> {
    // Send the last answers along; without a network they wait here for the next time
    let _ = sync(&app);
    let done = cloud(&state)?.sign_out(&state.study);
    eval(&app, "home", "window.refresh && refresh()");
    done
}

#[tauri::command(async)]
fn sync_now(app: AppHandle) -> Result<(), String> {
    sync(&app)
}

#[tauri::command(async)]
fn save_member(app: AppHandle, state: State<App>, name: &str, on_board: bool) -> Result<(), String> {
    cloud(&state)?.save_member(&state.study, name, on_board)?;
    eval(&app, "home", "window.refresh && refresh()");
    Ok(())
}

#[tauri::command(async)]
fn get_board(app: AppHandle, state: State<App>) -> Result<serde_json::Value, String> {
    sync(&app)?; // so that the learner's own row is up to date
    cloud(&state)?.leaderboard(&state.study)
}

#[tauri::command(async)]
fn get_people(state: State<App>) -> Result<serde_json::Value, String> {
    cloud(&state)?.ask(&state.study, "people", &json!({}))
}

#[tauri::command(async)]
fn add_people(state: State<App>, text: &str) -> Result<usize, String> {
    cloud(&state)?.add_people(&state.study, text)
}

#[tauri::command(async)]
fn remove_person(state: State<App>, entry: &str) -> Result<(), String> {
    cloud(&state)?.ask(&state.study, "remove_person", &json!({ "p_entry": entry })).map(drop)
}

#[tauri::command(async)]
fn set_admin(state: State<App>, email: &str, admin: bool) -> Result<(), String> {
    cloud(&state)?.ask(&state.study, "set_admin", &json!({ "p_email": email, "p_admin": admin })).map(drop)
}

#[tauri::command]
fn company_words(state: State<App>) -> serde_json::Value {
    json!(lock(&state.study).company_words().collect::<Vec<_>>())
}

/// Look at a CSV file, or share its words with everybody when `save` is set.
#[tauri::command(async)]
fn import_company_words(app: AppHandle, state: State<App>, text: &str, save: bool) -> Result<serde_json::Value, String> {
    let (import, words) = lock(&state.study).read_company_file(text)?;
    if save {
        cloud(&state)?.change_words(&state.study, "add_company_words", &json!({ "p_words": words }))?;
        topics_changed(&app);
    }
    Ok(json!(import))
}

#[tauri::command(async)]
fn remove_company_words(app: AppHandle, state: State<App>, word: Option<&str>) -> Result<(), String> {
    cloud(&state)?.change_words(&state.study, "remove_company_words", &json!({ "p_word": word }))?;
    topics_changed(&app);
    Ok(())
}

#[tauri::command]
fn practise(app: AppHandle, state: State<App>, word: &str, remembered: bool) -> Result<(), String> {
    let saved = lock(&state.study).practise(word, remembered, now());
    refresh_menu(&app);
    saved.map_err(|error| error.to_string())
}

#[tauri::command]
fn get_quiz(state: State<App>) -> Result<serde_json::Value, String> {
    let quiz = lock(&state.study).quiz(now(), Local::now().timestamp_micros() as u64);
    quiz.map(|questions| json!(questions)).map_err(|error| error.to_string())
}

#[tauri::command]
fn get_stats(state: State<App>) -> Result<serde_json::Value, String> {
    let stats = lock(&state.study).stats(now());
    stats.map(|stats| json!(stats)).map_err(|error| error.to_string())
}

#[tauri::command]
fn own_words(state: State<App>) -> serde_json::Value {
    json!(lock(&state.study).own_words().collect::<Vec<_>>())
}

/// Look at a CSV file, or add its words when `save` is set.
#[tauri::command]
fn import_words(app: AppHandle, state: State<App>, text: &str, save: bool) -> Result<serde_json::Value, String> {
    let import = lock(&state.study).import(text, save)?;
    if save {
        topics_changed(&app);
    }
    Ok(json!(import))
}

/// Remove one of the learner's own words, or all of them.
#[tauri::command]
fn remove_words(app: AppHandle, state: State<App>, word: Option<&str>) -> Result<(), String> {
    let removed = lock(&state.study).remove_own(word);
    topics_changed(&app);
    removed.map_err(|error| error.to_string())
}

/// The learner's own topic comes and goes with its words. An open settings
/// window must not save the old choice of topics over the new one.
fn topics_changed(app: &AppHandle) {
    refresh_menu(app);
    if let Some(settings) = app.get_webview_window("settings") {
        let _ = settings.eval("window.load && load()");
    }
}

#[tauri::command]
fn show_settings(app: AppHandle) {
    open_settings(&app);
}

#[tauri::command]
fn call_cat(app: AppHandle) {
    visit(&app, true);
}

/// First visit: store the chosen level and hand back the first word.
#[tauri::command]
fn choose_level(app: AppHandle, state: State<App>, level: &str) -> Result<Option<Card>, String> {
    set_level(&app, level)?;
    Ok(pick_card(&state, true))
}

#[tauri::command]
fn card_area(app: AppHandle, area: Option<overlay::Area>) {
    overlay::set_card_area(&app, area);
}

/// "later" records nothing, so the same word simply comes up again.
#[tauri::command]
fn answered(app: AppHandle, state: State<App>, kind: &str) -> Result<(), String> {
    let word = lock(&state.current).take();
    if let (Some(word), "yes" | "no") = (word, kind) {
        let saved = lock(&state.study).answer(&word, kind == "yes", now());
        saved.map_err(|error| error.to_string())?;
        refresh_menu(&app);
    }
    Ok(())
}

#[tauri::command]
fn visit_done(app: AppHandle) {
    overlay::close(&app);
    tell_home(&app, false);
}

fn keep_timetable(app: AppHandle) {
    let state: State<App> = app.state();
    let mut shown = None;
    loop {
        thread::sleep(CLOCK_CHECK);
        let now = now();
        // The menu goes stale at midnight and when a pause runs out
        let current = (now.date(), lock(&state.study).paused_until(now).unwrap_or(None));
        if shown.replace(current) != Some(current) {
            refresh_menu(&app);
        }
        let due = lock(&state.study).claim_visit(now);
        match due {
            Ok(true) => visit(&app, false),
            Ok(false) => {}
            Err(error) => eprintln!("could not check the timetable: {error}"),
        }
    }
}

fn setup(app: &mut tauri::App) -> Result<(), Box<dyn std::error::Error>> {
    #[cfg(target_os = "macos")]
    app.set_activation_policy(ActivationPolicy::Accessory);

    let folder = app.path().app_data_dir()?;
    std::fs::create_dir_all(&folder)?;
    let study = Study::new(Connection::open(folder.join("catlish.db"))?)?;

    let topic = MenuItem::with_id(app, "topic", "", false, None::<&str>)?;
    let today = MenuItem::with_id(app, "today", "", false, None::<&str>)?;
    let call = MenuItem::with_id(app, "call", "", true, None::<&str>)?;
    let home = MenuItem::with_id(app, "home", "Mở Catlish", true, None::<&str>)?;
    let a1 = CheckMenuItem::with_id(app, "A1", "Từ mới cấp A1", true, false, None::<&str>)?;
    let a2 = CheckMenuItem::with_id(app, "A2", "Từ mới cấp A2", true, false, None::<&str>)?;
    let b1 = CheckMenuItem::with_id(app, "B1", "Từ mới cấp B1", true, false, None::<&str>)?;
    let b2 = CheckMenuItem::with_id(app, "B2", "Từ mới cấp B2", true, false, None::<&str>)?;
    let c1 = CheckMenuItem::with_id(app, "C1", "Từ mới cấp C1", true, false, None::<&str>)?;
    let c2 = CheckMenuItem::with_id(app, "C2", "Từ mới cấp C2", true, false, None::<&str>)?;
    let quit = MenuItem::with_id(app, "quit", "Thoát Catlish", true, None::<&str>)?;
    let settings = MenuItem::with_id(app, "settings", "Cài đặt…", true, if cfg!(target_os = "macos") { Some("Cmd+,") } else { None })?;
    let version = MenuItem::with_id(app, "version", "", false, None::<&str>)?;
    let resume = MenuItem::with_id(app, "resume", "Tiếp tục ngay", false, None::<&str>)?;
    let line = || PredefinedMenuItem::separator(app);
    let pause_menu = Submenu::with_items(
        app,
        "Tạm dừng",
        true,
        &[
            &MenuItem::with_id(app, "pause-hour", "Trong 1 giờ", true, None::<&str>)?,
            &MenuItem::with_id(app, "pause-day", "Đến hết hôm nay", true, None::<&str>)?,
            &line()?,
            &resume,
        ],
    )?;
    let menu = Menu::with_items(
        app,
        &[&topic, &today, &line()?, &home, &call, &pause_menu, &line()?, &a1, &a2, &b1, &b2, &c1, &c2, &line()?, &version, &settings, &quit],
    )?;
    // The menu bar tints a plain shape; the taskbar may be light or dark, so it gets the coloured icon
    #[cfg(target_os = "macos")]
    let tray = TrayIconBuilder::new().icon_templated(tauri::include_image!("icons/tray.png"));
    #[cfg(windows)]
    let tray = TrayIconBuilder::new().icon(tauri::include_image!("icons/tray-windows.png"));
    tray
        .tooltip("Catlish")
        .menu(&menu)
        .on_menu_event(|app, event| match event.id().as_ref() {
            "call" => visit(app, true),
            level @ ("A1" | "A2" | "B1" | "B2" | "C1" | "C2") => {
                if let Err(error) = set_level(app, level) {
                    eprintln!("could not save the level: {error}");
                }
            }
            "pause-hour" => pause(app, Some(now() + TimeDelta::hours(1))),
            "pause-day" => pause(app, Some((now().date() + TimeDelta::days(1)).and_time(NaiveTime::MIN))),
            "resume" => pause(app, None),
            "home" | "version" => open_home(app),
            "settings" => open_settings(app),
            "quit" => app.exit(0),
            _ => {}
        })
        .build(app)?;

    let this = app.package_info().version.to_string();
    let updated_to = study.value(UPDATED_TO)?.filter(|version| *version == this);
    study.set_value(UPDATED_TO, "")?;
    // After an update the user is waiting for the app to come back
    let expected = updated_to.is_some() || !login::started_by_system();

    app.manage(update::Found::default());
    app.manage(App {
        study: Mutex::new(study),
        cloud: Cloud::new(),
        current: Mutex::new(None),
        visit_started: Mutex::new(now()),
        out: Mutex::new(false),
        updated_to: Mutex::new(updated_to),
        menu: MenuItems { topic, today, resume, version, call, levels: vec![a1, a2, b1, b2, c1, c2] },
    });
    refresh_menu(app.handle());

    // Starting along with the computer should stay quiet
    if expected {
        open_home(app.handle());
    }
    let handle = app.handle().clone();
    thread::spawn(move || keep_timetable(handle));
    let handle = app.handle().clone();
    thread::spawn(move || loop {
        if let Err(error) = sync(&handle) {
            eprintln!("could not sync: {error}");
        }
        thread::sleep(SYNC_EVERY);
    });
    update::keep_looking(app.handle().clone(), |app| {
        refresh_menu(app);
        eval(app, "home", "window.refresh && refresh()");
    });
    Ok(())
}

fn main() {
    let builder = tauri::Builder::default();
    // Starting up must not take the keyboard away from the current app
    #[cfg(target_os = "macos")]
    let builder = builder.activate_ignoring_other_apps(false);
    // Windows starts a second copy when the app is opened again; hand over to the first
    #[cfg(windows)]
    let builder = builder.plugin(tauri_plugin_single_instance::init(|app, _, _| open_home(app)));
    builder
        .invoke_handler(tauri::generate_handler![
            card_area,
            answered,
            visit_done,
            choose_level,
            get_home,
            show_settings,
            practise,
            get_quiz,
            get_stats,
            own_words,
            import_words,
            remove_words,
            call_cat,
            send_code,
            sign_in,
            sign_out,
            sync_now,
            save_member,
            get_board,
            get_people,
            add_people,
            remove_person,
            set_admin,
            company_words,
            import_company_words,
            remove_company_words,
            get_settings,
            save_settings,
            set_login,
            check_update,
            install_update
        ])
        .plugin(tauri_plugin_updater::Builder::new().build())
        .setup(setup)
        .build(tauri::generate_context!())
        .expect("failed to start Catlish")
        .run(|_app, event| match event {
            // Closing a window must not quit the app; only an explicit exit (with a code) does
            RunEvent::ExitRequested { code: None, api, .. } => api.prevent_exit(),
            // Opened again from Finder or Spotlight while already running
            #[cfg(target_os = "macos")]
            RunEvent::Reopen { .. } => open_home(_app),
            _ => {}
        });
}
