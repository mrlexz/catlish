//! The shared database: signing in with a code sent by email, and exchanging
//! progress. The server side is in supabase/migrations. Without an address in
//! cloud.json the app works as before, on this computer only.
//!
//! Every request runs off the main thread, and never while the study is locked.

use std::{
    sync::{Mutex, MutexGuard},
    time::{Duration, Instant},
};

use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use ureq::{
    tls::{RootCerts, TlsConfig, TlsProvider},
    Agent,
};

use crate::study::{
    shared::{Batch, CompanyWord},
    Study,
};

const TIMEOUT: Duration = Duration::from_secs(20);
/// Renew the pass a little early, so that it does not run out on the way.
const MARGIN: Duration = Duration::from_secs(60);

const OFFLINE: &str = "Không kết nối được máy chủ. Kiểm tra mạng rồi thử lại.";
const EXPIRED: &str = "Phiên đăng nhập đã hết. Đăng nhập lại để đồng bộ tiếp.";

#[derive(Deserialize)]
struct Address {
    url: String,
    /// The publishable key. It is meant to be public: it opens nothing by itself.
    key: String,
}

/// Who is signed in, as kept in the settings table.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(default)]
struct Account {
    id: String,
    email: String,
    /// Empty until the learner has chosen one.
    name: String,
    on_board: bool,
    admin: bool,
    /// Stays on this computer; a new one comes with every renewal.
    refresh: String,
}

pub struct Cloud {
    address: Address,
    agent: Agent,
    /// Held for a whole exchange: a refresh token works only once, so two
    /// threads must never renew the pass at the same time.
    pass: Mutex<Option<(String, Instant)>>,
    problem: Mutex<Option<String>>,
}

type Outcome<T> = Result<T, String>;

fn lock<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
    mutex.lock().unwrap_or_else(|poisoned| poisoned.into_inner())
}

fn storing(error: rusqlite::Error) -> String {
    format!("Không lưu được trên máy: {error}")
}

/// What the server says, in words for the learner.
fn explain(status: u16, body: &Value) -> String {
    let text = body.to_string();
    let has = |part: &str| text.contains(part);
    if has("not_allowed") || has("signup_disabled") || has("email_address_not_authorized") {
        "Email này chưa có trong danh sách của công ty. Nhờ người quản lý Catlish thêm vào.".into()
    } else if has("otp_expired") || has("invalid_grant") {
        "Mã không đúng hoặc đã hết hạn. Xem lại email, hoặc gửi mã mới.".into()
    } else if status == 429 {
        "Vừa gửi mã rồi. Chờ một phút rồi thử lại.".into()
    } else if has("not_admin") {
        "Chỉ người quản lý mới làm được việc này.".into()
    } else if has("is_self") {
        "Bạn không thể tự xóa hoặc tự bỏ quyền của mình.".into()
    } else if has("by_domain") {
        "Người này được vào nhờ cả tên miền, nên không xóa riêng được.".into()
    } else if has("not_joined") {
        "Người này chưa đăng nhập lần nào, nên chưa cấp quyền được.".into()
    } else if has("too_much") {
        "Danh sách dài quá giới hạn.".into()
    } else if has("email_address_invalid") || has("validation_failed") || has("bad_email") {
        "Email này chưa đúng.".into()
    } else {
        format!("Máy chủ báo lỗi {status}. Thử lại sau ít phút.")
    }
}

impl Cloud {
    /// None when this build has no shared database.
    pub fn new() -> Option<Self> {
        #[allow(unused_mut)]
        let mut text = include_str!("../cloud.json").to_string();
        #[cfg(debug_assertions)]
        if let Ok(test) = std::env::var("CATLISH_CLOUD") {
            text = test;
        }
        let address: Address = serde_json::from_str(&text).expect("cloud.json must hold a url and a key");
        if address.url.is_empty() {
            return None;
        }
        // The system's own TLS, which also trusts what the company's IT has installed
        let tls = TlsConfig::builder().provider(TlsProvider::NativeTls).root_certs(RootCerts::PlatformVerifier).build();
        let agent = Agent::config_builder().timeout_global(Some(TIMEOUT)).http_status_as_error(false).tls_config(tls).build().into();
        Some(Self { address, agent, pass: Mutex::new(None), problem: Mutex::new(None) })
    }

    fn post(&self, path: &str, pass: Option<&str>, body: &Value) -> Outcome<(u16, Value)> {
        let mut request = self.agent.post(format!("{}{path}", self.address.url)).header("apikey", &self.address.key);
        if let Some(pass) = pass {
            request = request.header("Authorization", format!("Bearer {pass}"));
        }
        let mut response = request.send_json(body).map_err(|error| {
            eprintln!("could not reach the server: {error}");
            OFFLINE.to_string()
        })?;
        let status = response.status().as_u16();
        // Some calls answer with nothing at all
        let text = response.body_mut().read_to_string().map_err(|_| OFFLINE)?;
        Ok((status, serde_json::from_str(&text).unwrap_or(Value::Null)))
    }

    fn account(study: &Mutex<Study>) -> Outcome<Option<Account>> {
        let saved = lock(study).value("account").map_err(storing)?;
        Ok(saved.and_then(|json| serde_json::from_str(&json).ok()))
    }

    fn store(study: &Mutex<Study>, account: &Account) -> Outcome<()> {
        lock(study).set_value("account", &json!(account).to_string()).map_err(storing)
    }

    /// Call a database function as the signed-in learner.
    fn call(&self, study: &Mutex<Study>, pass: &mut Option<(String, Instant)>, name: &str, body: &Value) -> Outcome<Value> {
        for attempt in 0..2 {
            if pass.as_ref().is_none_or(|(_, until)| Instant::now() >= *until) {
                *pass = Some(self.renew(study)?);
            }
            let (token, _) = pass.as_ref().expect("just renewed");
            let (status, answer) = self.post(&format!("/rest/v1/rpc/{name}"), Some(token), body)?;
            match status {
                200..=299 => return Ok(answer),
                // The clock may have jumped, for one after sleep
                401 if attempt == 0 => *pass = None,
                _ => return Err(explain(status, &answer)),
            }
        }
        Err(EXPIRED.into())
    }

    fn renew(&self, study: &Mutex<Study>) -> Outcome<(String, Instant)> {
        let mut account = Self::account(study)?.filter(|a| !a.refresh.is_empty()).ok_or(EXPIRED)?;
        let (status, answer) =
            self.post("/auth/v1/token?grant_type=refresh_token", None, &json!({ "refresh_token": account.refresh }))?;
        match status {
            200..=299 => {}
            400 | 401 | 403 => {
                account.refresh.clear();
                Self::store(study, &account)?;
                return Err(EXPIRED.into());
            }
            _ => return Err(explain(status, &answer)),
        }
        let (pass, refresh) = read_session(&answer)?;
        account.refresh = refresh;
        Self::store(study, &account)?;
        Ok(pass)
    }

    pub fn send_code(&self, email: &str) -> Outcome<()> {
        let (status, answer) = self.post("/auth/v1/otp", None, &json!({ "email": email.trim(), "create_user": true }))?;
        if status < 300 { Ok(()) } else { Err(explain(status, &answer)) }
    }

    pub fn sign_in(&self, study: &Mutex<Study>, email: &str, code: &str) -> Outcome<()> {
        let mut pass = lock(&self.pass);
        let code: String = code.split_whitespace().collect();
        let (status, answer) =
            self.post("/auth/v1/verify", None, &json!({ "type": "email", "email": email.trim(), "token": code }))?;
        if status >= 300 {
            return Err(explain(status, &answer));
        }
        let (new_pass, refresh) = read_session(&answer)?;
        let id = answer["user"]["id"].as_str().ok_or("Máy chủ trả lời không đúng.")?;
        lock(study).belongs_to(id)?;
        Self::store(study, &Account { id: id.into(), email: email.trim().into(), refresh, ..Default::default() })?;
        *pass = Some(new_pass);
        Ok(())
    }

    /// Forget the account here. The progress stays, on both sides.
    pub fn sign_out(&self, study: &Mutex<Study>) -> Outcome<()> {
        let mut pass = lock(&self.pass);
        if let Some((token, _)) = pass.take() {
            // Only this computer. It is signed out here even if the server cannot be told
            let _ = self.post("/auth/v1/logout?scope=local", Some(&token), &json!({}));
        }
        *lock(&self.problem) = None;
        lock(study).set_value("account", "").map_err(storing)
    }

    /// Exchange everything new. Returns whether anything here changed; does
    /// nothing while nobody is signed in.
    pub fn sync(&self, study: &Mutex<Study>) -> Outcome<bool> {
        let mut pass = lock(&self.pass);
        if Self::account(study)?.is_none_or(|a| a.refresh.is_empty()) {
            return Ok(false);
        }
        let result = self.exchange(study, &mut pass);
        *lock(&self.problem) = result.as_ref().err().cloned();
        result
    }

    fn exchange(&self, study: &Mutex<Study>, pass: &mut Option<(String, Instant)>) -> Outcome<bool> {
        #[derive(Deserialize)]
        struct Member {
            name: String,
            on_board: bool,
        }
        #[derive(Deserialize)]
        struct Reply {
            cursor: i64,
            more: bool,
            admin: bool,
            member: Option<Member>,
            #[serde(flatten)]
            batch: Batch,
        }
        let mut changed = false;
        loop {
            let (sent, since) = {
                let study = lock(study);
                (study.unsent().map_err(storing)?, study.cursor().map_err(storing)?)
            };
            let body = json!({ "p_since": since, "p_progress": sent.progress, "p_answers": sent.answers });
            let reply = self.call(study, pass, "sync", &body)?;
            let reply: Reply = serde_json::from_value(reply).map_err(|_| "Máy chủ trả lời không đúng.")?;
            changed |= lock(study).exchanged(&sent, &reply.batch, reply.cursor).map_err(storing)?;
            if !sent.is_empty() || reply.more {
                continue;
            }
            // Read it again: calls may have renewed the refresh token
            if let Some(mut account) = Self::account(study)? {
                let before = account.clone();
                account.admin = reply.admin;
                if let Some(member) = reply.member {
                    (account.name, account.on_board) = (member.name, member.on_board);
                }
                if account != before {
                    Self::store(study, &account)?;
                    changed = true;
                }
            }
            break;
        }
        changed |= self.fetch_words(study, pass)?;
        let now = chrono::Local::now().format("%H:%M ngày %d/%m").to_string();
        lock(study).set_value("synced_at", &now).map_err(storing)?;
        Ok(changed)
    }

    fn fetch_words(&self, study: &Mutex<Study>, pass: &mut Option<(String, Instant)>) -> Outcome<bool> {
        let words = self.call(study, pass, "company_words", &json!({}))?;
        let words: Vec<CompanyWord> = serde_json::from_value(words).map_err(|_| "Máy chủ trả lời không đúng.")?;
        let changed = lock(study).set_company_words(&words).map_err(storing);
        changed
    }

    pub fn save_member(&self, study: &Mutex<Study>, name: &str, on_board: bool) -> Outcome<()> {
        let name = name.trim();
        if name.is_empty() || name.chars().count() > 30 {
            return Err("Tên hiển thị phải có từ 1 đến 30 ký tự.".into());
        }
        let mut pass = lock(&self.pass);
        self.call(study, &mut pass, "save_member", &json!({ "p_name": name, "p_on_board": on_board }))?;
        let mut account = Self::account(study)?.ok_or(EXPIRED)?;
        (account.name, account.on_board) = (name.into(), on_board);
        Self::store(study, &account)
    }

    pub fn leaderboard(&self, study: &Mutex<Study>) -> Outcome<Value> {
        let today = chrono::Local::now().format("%Y-%m-%d").to_string();
        self.ask(study, "leaderboard", &json!({ "p_today": today }))
    }

    /// Call one of the server's functions that change nothing on this computer.
    pub fn ask(&self, study: &Mutex<Study>, function: &str, body: &Value) -> Outcome<Value> {
        self.call(study, &mut lock(&self.pass), function, body)
    }

    /// Let everybody in this text in: addresses in any order, as pasted from a mail or a sheet.
    pub fn add_people(&self, study: &Mutex<Study>, text: &str) -> Outcome<usize> {
        let emails = read_emails(text)?;
        self.ask(study, "add_people", &json!({ "p_emails": emails }))?;
        Ok(emails.len())
    }

    /// Add words to the company's list, or remove one or all (null) of them.
    pub fn change_words(&self, study: &Mutex<Study>, function: &str, body: &Value) -> Outcome<()> {
        let mut pass = lock(&self.pass);
        self.call(study, &mut pass, function, body)?;
        self.fetch_words(study, &mut pass).map(drop)
    }

    /// For the pages. Never contains a token.
    pub fn status(&self, study: &Mutex<Study>) -> Value {
        let account = Self::account(study).ok().flatten();
        let synced = lock(study).value("synced_at").ok().flatten();
        match account {
            Some(a) => json!({
                "available": true, "signedIn": !a.refresh.is_empty(), "email": a.email, "name": a.name, "onBoard": a.on_board,
                "admin": a.admin && !a.refresh.is_empty(), "synced": synced, "problem": if a.refresh.is_empty() { Some(EXPIRED.to_string()) } else { lock(&self.problem).clone() },
            }),
            None => json!({ "available": true, "signedIn": false, "admin": false }),
        }
    }
}

fn read_emails(text: &str) -> Outcome<Vec<String>> {
    let mut emails: Vec<String> = Vec::new();
    for part in text.split(['\n', ',', ';']) {
        // "An Nguyễn <an@company.com>", the way mail programs copy it
        let part = part.split_once('<').and_then(|(_, rest)| rest.split_once('>')).map_or(part, |(email, _)| email);
        for word in part.split_whitespace() {
            let good = word.split_once('@').is_some_and(|(name, host)| {
                !name.is_empty() && !host.contains('@') && host.split('.').count() > 1 && host.split('.').all(|label| !label.is_empty())
            });
            if !good {
                return Err(format!("“{word}” không phải là email."));
            }
            let email = word.to_lowercase();
            if !emails.contains(&email) {
                emails.push(email);
            }
        }
    }
    if emails.is_empty() { Err("Nhập ít nhất một email.".into()) } else { Ok(emails) }
}

/// The pass with its end, and the refresh token for the next one.
fn read_session(answer: &Value) -> Outcome<((String, Instant), String)> {
    let text = |key: &str| answer[key].as_str().map(String::from).ok_or("Máy chủ trả lời không đúng.");
    let life = Duration::from_secs(answer["expires_in"].as_u64().unwrap_or(3600)).saturating_sub(MARGIN);
    Ok(((text("access_token")?, Instant::now() + life), text("refresh_token")?))
}

#[cfg(test)]
mod tests {
    use super::*;
    use chrono::NaiveDate;
    use rusqlite::Connection;

    fn computer() -> Mutex<Study> {
        Mutex::new(Study::new(Connection::open_in_memory().unwrap()).unwrap())
    }
    fn learn(study: &Mutex<Study>, word: &str) {
        let noon = NaiveDate::from_ymd_opt(2026, 12, 24).unwrap().and_hms_opt(12, 0, 0).unwrap();
        lock(study).answer(word, true, noon).unwrap();
    }
    fn known(study: &Mutex<Study>) -> usize {
        lock(study).flashcards(chrono::Local::now().naive_local()).unwrap().len()
    }

    #[test]
    fn the_shipped_address_is_complete() {
        let address: Address = serde_json::from_str(include_str!("../cloud.json")).unwrap();
        assert_eq!(address.url.is_empty(), address.key.is_empty());
        assert!(address.url.is_empty() || address.url.starts_with("https://") && !address.url.ends_with('/'));
        // A secret key would open everybody's data to anyone who has the app
        assert!(!address.key.starts_with("sb_secret_") && !address.key.contains("service_role"));
    }

    #[test]
    fn pasted_addresses() {
        let read = read_emails("An@Company.test, Bình Trần <binh@company.test>;\n\ncu@x.vn an@company.test\n").unwrap();
        assert_eq!(read, ["an@company.test", "binh@company.test", "cu@x.vn"]);
        assert_eq!(read_emails("an@x.vn\nbinh.vn").unwrap_err(), "“binh.vn” không phải là email.");
        for bad in ["", " ,\n", "@x.vn", "a@x", "a@x..vn", "a@b@c.vn", "a@x.vn."] {
            assert!(read_emails(bad).is_err(), "{bad}");
        }
    }

    /// Needs a network. Sends no mail, as the address is on nobody's list.
    #[test]
    #[ignore]
    fn strangers_are_refused() {
        let cloud = Cloud::new().unwrap();
        assert!(cloud.send_code("stranger@example.com").unwrap_err().contains("danh sách"));
        assert!(cloud.sign_in(&computer(), "stranger@example.com", "000000").unwrap_err().contains("Mã không đúng"));
    }

    /// Needs supabase/tests/server.py; see run-app.sh next to it.
    #[test]
    #[ignore]
    fn whole_company() {
        let cloud = Cloud::new().expect("CATLISH_CLOUD must point to the test server");
        let (work, home, colleague) = (computer(), computer(), computer());
        learn(&work, "deadline"); // before there was an account
        assert!(!cloud.sync(&work).unwrap());

        assert!(cloud.send_code("someone@evil.test").unwrap_err().contains("danh sách"));
        cloud.send_code(" Boss@company.test ").unwrap();
        assert!(cloud.sign_in(&work, "Boss@company.test", "000000").unwrap_err().contains("Mã không đúng"));
        cloud.sign_in(&work, "Boss@company.test", "123 456").unwrap();
        cloud.sync(&work).unwrap();
        assert!(!cloud.status(&work).to_string().contains(&lock(&cloud.pass).as_ref().unwrap().0));
        assert_eq!(cloud.status(&work)["admin"], true);

        // Each computer runs its own copy of the app
        let second = Cloud::new().unwrap();
        second.send_code("boss@company.test").unwrap();
        second.sign_in(&home, "boss@company.test", "123456").unwrap();
        assert!(second.sync(&home).unwrap());
        assert_eq!(known(&home), 1);
        learn(&home, "client");
        second.sync(&home).unwrap();
        *lock(&cloud.pass) = None; // as after a restart
        assert!(cloud.sync(&work).unwrap());
        assert_eq!(known(&work), 2);
        assert!(!cloud.sync(&work).unwrap());

        let (_, words) = lock(&work).read_company_file("onboarding,hội nhập\n\"it's\",\"dấu ' và \\\"").unwrap();
        cloud.change_words(&work, "add_company_words", &json!({ "p_words": words })).unwrap();
        assert_eq!(lock(&work).company_words().count(), 2);

        let third = Cloud::new().unwrap();
        third.send_code("an@company.test").unwrap();
        third.sign_in(&colleague, "an@company.test", "123456").unwrap();
        third.sync(&colleague).unwrap();
        assert_eq!((known(&colleague), lock(&colleague).company_words().count()), (0, 2));
        assert!(third.change_words(&colleague, "remove_company_words", &json!({ "p_word": null })).unwrap_err().contains("quản lý"));

        assert_eq!(third.leaderboard(&colleague).unwrap(), json!([]));
        assert!(third.save_member(&colleague, " ", true).is_err());
        third.save_member(&colleague, "Bạn O'An", true).unwrap();
        assert_eq!(third.leaderboard(&colleague).unwrap()[0]["name"], "Bạn O'An");

        // The admin manages the list
        assert!(third.ask(&colleague, "people", &json!({})).unwrap_err().contains("quản lý"));
        assert_eq!(cloud.add_people(&work, "Chi <chi@else.test>").unwrap(), 1);
        let people = cloud.ask(&work, "people", &json!({})).unwrap();
        assert_eq!((people[0]["entry"].as_str(), people[0]["me"].as_bool()), (Some("boss@company.test"), Some(true)));
        assert!(people.as_array().unwrap().iter().any(|p| p["entry"] == "chi@else.test" && p["joined"] == false));
        let admin = |email: &str, on: bool| cloud.ask(&work, "set_admin", &json!({ "p_email": email, "p_admin": on }));
        assert!(admin("chi@else.test", true).unwrap_err().contains("chưa đăng nhập"));
        assert!(admin("boss@company.test", false).unwrap_err().contains("của mình"));
        let fourth = Cloud::new().unwrap();
        fourth.send_code("chi@else.test").unwrap();
        let chi = computer();
        fourth.sign_in(&chi, "chi@else.test", "123456").unwrap();
        admin("chi@else.test", true).unwrap();
        fourth.sync(&chi).unwrap();
        assert_eq!(fourth.status(&chi)["admin"], true);
        cloud.ask(&work, "remove_person", &json!({ "p_entry": "chi@else.test" })).unwrap();
        assert!(fourth.sync(&chi).unwrap_err().contains("danh sách"));

        // Signing out keeps the words here; another account does not get them
        cloud.sign_out(&work).unwrap();
        assert_eq!((known(&work), cloud.status(&work)["signedIn"].clone()), (2, json!(false)));
        cloud.send_code("binh@company.test").unwrap();
        cloud.sign_in(&work, "binh@company.test", "123456").unwrap();
        cloud.sync(&work).unwrap();
        assert_eq!(known(&work), 0);

        // A session ended elsewhere asks for a new code, and loses nothing
        learn(&home, "deadline");
        let mut account = Cloud::account(&home).unwrap().unwrap();
        account.refresh = "gone".into();
        Cloud::store(&home, &account).unwrap();
        *lock(&second.pass) = None;
        assert_eq!(second.sync(&home).unwrap_err(), EXPIRED);
        assert_eq!((second.status(&home)["signedIn"].clone(), known(&home)), (json!(false), 2));
        assert!(!lock(&home).unsent().unwrap().is_empty());
        second.send_code("boss@company.test").unwrap();
        second.sign_in(&home, "boss@company.test", "123456").unwrap();
        second.sync(&home).unwrap();
        assert!(lock(&home).unsent().unwrap().is_empty());
    }
}
