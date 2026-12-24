//! What to teach and when: the word list, spaced repetition and the daily
//! timetable. No UI and no clock here; callers pass in the current time.

mod own;
mod quiz;
pub mod shared;
mod stats;

use std::collections::{HashMap, HashSet};

use chrono::{Datelike, Duration, NaiveDate, NaiveDateTime, NaiveTime, Timelike};
use rusqlite::{params, Connection, OptionalExtension, Result};
use serde::{Deserialize, Serialize};

/// A visit missed by more than this (Mac asleep, app closed) is dropped, never queued.
const GRACE_MINUTES: i64 = 5;

/// Days until the next review after each success. After the last one a word is learned.
const INTERVALS: [i64; 5] = [1, 3, 7, 14, 30];
const RETRY_HOURS: i64 = 2;

/// Longest name for the boss, so that it fits the desk sign and the menu.
const MAX_NAME: usize = 20;

/// The topic of the learner's own words. It only exists while there are any.
const OWN: &str = "own";
/// The topic of the words the company shares, likewise.
const COMPANY: &str = "company";

const TOPICS: [(&str, &str); 7] = [
    ("work", "Công việc"),
    ("travel", "Du lịch"),
    ("technology", "Công nghệ"),
    ("health", "Sức khỏe"),
    ("feelings", "Cảm xúc và quan hệ"),
    (COMPANY, "Từ của công ty"),
    (OWN, "Từ của bạn"),
];

/// Topics that come and go with their words and are taught at every level.
fn is_added(topic: &str) -> bool {
    topic == OWN || topic == COMPANY
}

/// A1 to C1 follow the Oxford 3000 and 5000, C2 the Octanove Vocabulary Profile.
const LEVELS: [&str; 6] = ["A1", "A2", "B1", "B2", "C1", "C2"];

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(default)]
pub struct Settings {
    pub level: String,
    pub new_per_day: i64,
    /// Ids from TOPICS.
    pub topics: Vec<String>,
    /// Visiting hours, in minutes after midnight.
    pub start: i64,
    pub end: i64,
    /// Average minutes between visits.
    pub interval: i64,
    /// Who brings the words: "cat" or "boss".
    pub character: String,
    /// What the learner calls the boss.
    pub boss_name: String,
    /// How the boss talks: 0 gentle, 1 normal, 2 stern.
    pub mood: i64,
}

impl Default for Settings {
    fn default() -> Self {
        Self {
            level: "B1".into(),
            new_per_day: 8,
            topics: TOPICS.iter().filter(|(id, _)| !is_added(id)).map(|(id, _)| id.to_string()).collect(),
            start: 9 * 60,
            end: 17 * 60,
            interval: 30,
            character: "boss".into(),
            boss_name: "Anh Hồ".into(),
            mood: 1,
        }
    }
}

impl Settings {
    /// The message is shown to the user as is.
    fn check(&self) -> std::result::Result<(), &'static str> {
        if !LEVELS.contains(&self.level.as_str()) {
            return Err("Cấp độ này chưa có bộ từ.");
        }
        if self.topics.is_empty() || !self.topics.iter().all(|t| TOPICS.iter().any(|(id, _)| id == t)) {
            return Err("Chọn ít nhất một chủ đề.");
        }
        if !(1..=20).contains(&self.new_per_day) {
            return Err("Số từ mới mỗi ngày phải từ 1 đến 20.");
        }
        if !(20..=240).contains(&self.interval) {
            return Err("Khoảng cách giữa hai lượt phải từ 20 phút đến 4 giờ.");
        }
        if self.start < 0 || self.end > 24 * 60 || self.end - self.start < self.interval {
            return Err("Giờ kết thúc phải sau giờ bắt đầu, đủ cho ít nhất một lượt.");
        }
        if !["cat", "boss"].contains(&self.character.as_str()) || !(0..=2).contains(&self.mood) {
            return Err("Nhân vật này chưa có trong app.");
        }
        if self.boss_name.trim().is_empty() || self.boss_name.chars().count() > MAX_NAME {
            return Err("Tên sếp phải có từ 1 đến 20 ký tự.");
        }
        Ok(())
    }

    /// The character's name inside a sentence.
    pub fn host_name(&self) -> &str {
        if self.character == "boss" { self.boss_name.trim() } else { "mèo" }
    }

    /// Visits per day: one per slot of `interval` minutes.
    fn slots(&self) -> i64 {
        (self.end - self.start) / self.interval
    }

    /// Visit time of a slot. The minute looks random but is fixed per day, so
    /// restarting the app never changes or repeats a visit.
    fn slot_time(&self, date: NaiveDate, slot: i64) -> NaiveDateTime {
        let third = self.interval / 3;
        let mix = (date.num_days_from_ce() as i64 * 7 + slot * 13 + slot * slot * 5) % (third + 1);
        day_start(date) + Duration::minutes(self.start + slot * self.interval + third + mix)
    }

    /// The topic of a day, rotating through the chosen ones.
    pub fn topic_of(&self, date: NaiveDate) -> (&'static str, &'static str) {
        let chosen: Vec<_> = TOPICS.into_iter().filter(|(id, _)| self.topics.iter().any(|t| t == id)).collect();
        chosen[date.num_days_from_ce().rem_euclid(chosen.len() as i32) as usize]
    }
}

#[derive(Clone, Debug, Serialize)]
pub struct Word {
    /// Empty for added words.
    pub level: &'static str,
    #[serde(skip)]
    topic: &'static str,
    #[serde(rename = "w")]
    pub word: String,
    ipa: String,
    mean: String,
    ex: String,
    col: String,
}

/// One card for the cat to show.
#[derive(Clone, Debug, Serialize)]
pub struct Card {
    #[serde(flatten)]
    pub word: Word,
    pub review: bool,
}

/// A word the learner has already met, for the flashcard window.
#[derive(Clone, Debug, Serialize)]
pub struct Flashcard {
    #[serde(flatten)]
    word: Word,
    topic: &'static str,
    /// Scheduled for review now.
    due: bool,
    /// Forgotten the last time it counted.
    hard: bool,
}

/// Everything the home window shows besides the flashcards.
#[derive(Debug, Serialize)]
pub struct Overview {
    needs_welcome: bool,
    level: String,
    topic: &'static str,
    new_today: i64,
    new_per_day: i64,
    reviews_today: i64,
    /// Answers per day for the last seven days, today last.
    week: Vec<i64>,
    topics: Vec<TopicProgress>,
}

#[derive(Debug, Serialize)]
struct TopicProgress {
    id: &'static str,
    name: &'static str,
    met: usize,
    total: usize,
}

fn built_in_words() -> Vec<Word> {
    let lists = LEVELS.into_iter().zip([
        include_str!("../data/a1.txt"),
        include_str!("../data/a2.txt"),
        include_str!("../data/b1.txt"),
        include_str!("../data/b2.txt"),
        include_str!("../data/c1.txt"),
        include_str!("../data/c2.txt"),
    ]);
    let mut words = Vec::new();
    for (level, text) in lists {
        let mut topic = "";
        for line in text.lines().filter(|l| !l.is_empty()) {
            if let Some(name) = line.strip_prefix("# ") {
                topic = name;
                continue;
            }
            let fields: Vec<&'static str> = line.split('|').collect();
            let [word, ipa, mean, ex, col] = fields[..].try_into().map(|f: [&str; 5]| f.map(String::from)).unwrap_or_else(|_| {
                panic!("bad line in the {level} word list: {line}")
            });
            words.push(Word { level, topic, word, ipa, mean, ex, col });
        }
    }
    words
}

pub struct Study {
    db: Connection,
    words: Vec<Word>,
    settings: Settings,
}

impl Study {
    pub fn new(db: Connection) -> Result<Self> {
        db.execute_batch(
            "CREATE TABLE IF NOT EXISTS progress (
                 word TEXT PRIMARY KEY,
                 box  INTEGER NOT NULL,
                 due  TEXT               -- local time; NULL once learned
             );
             CREATE TABLE IF NOT EXISTS answers (
                 id         INTEGER PRIMARY KEY,
                 word       TEXT NOT NULL,
                 at         TEXT NOT NULL,
                 remembered INTEGER NOT NULL,
                 is_new     INTEGER NOT NULL
             );
             CREATE INDEX IF NOT EXISTS answers_at ON answers(at);
             CREATE TABLE IF NOT EXISTS own_words (
                 word TEXT PRIMARY KEY COLLATE NOCASE,
                 mean TEXT NOT NULL,
                 ex   TEXT NOT NULL,
                 ipa  TEXT NOT NULL,
                 col  TEXT NOT NULL
             );
             CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);",
        )?;
        shared::create_tables(&db)?;
        let mut study = Self { db, words: Vec::new(), settings: Settings::default() };
        study.reload_words()?;
        if let Some(saved) = study.value("settings")?.and_then(|json| serde_json::from_str::<Settings>(&json).ok()) {
            if saved.check().is_ok() {
                study.settings = saved;
            }
        } else if study.has_topic(COMPANY) {
            // The words arrived, but no level has been chosen yet
            study.settings.topics.push(COMPANY.into());
        } else if let Some(level) = study.value("level")?.filter(|l| LEVELS.contains(&l.as_str())) {
            // Written by the first version, which only stored the level
            study.settings.level = level;
        }
        Ok(study)
    }

    /// The learner's own words replace the company's with the same spelling, and those the built-in ones.
    fn reload_words(&mut self) -> Result<()> {
        let mut words = Vec::new();
        for (topic, table) in [(OWN, "own_words"), (COMPANY, "company_words")] {
            let mut query = self.db.prepare(&format!("SELECT word, ipa, mean, ex, col FROM {table} ORDER BY rowid"))?;
            let added = query.query_map([], |r| {
                Ok(Word { level: "", topic, word: r.get(0)?, ipa: r.get(1)?, mean: r.get(2)?, ex: r.get(3)?, col: r.get(4)? })
            })?;
            for word in added {
                words.push(word?);
            }
        }
        words.extend(built_in_words());
        let mut seen = HashSet::new();
        words.retain(|w| seen.insert(w.word.to_lowercase()));
        self.words = words;
        Ok(())
    }

    pub fn words_of<'a>(&'a self, topic: &'a str) -> impl Iterator<Item = &'a Word> {
        self.words.iter().filter(move |w| w.topic == topic)
    }

    fn has_topic(&self, topic: &str) -> bool {
        self.words_of(topic).next().is_some()
    }

    /// Choose an added topic when it gets its first words, and drop it with its last.
    fn topic_came_or_went(&mut self, topic: &str, had_some: bool) -> Result<()> {
        let has_some = self.has_topic(topic);
        let chosen = &mut self.settings.topics;
        if has_some && !had_some && !chosen.iter().any(|t| t == topic) {
            chosen.push(topic.into());
        } else if !has_some {
            chosen.retain(|t| t != topic);
            if chosen.is_empty() {
                *chosen = Settings::default().topics;
            }
        }
        // Until a level is chosen there is nothing to store, or the welcome would be skipped
        if self.needs_welcome()? { Ok(()) } else { self.store_settings() }
    }

    /// (id, name) of the topics there are words for.
    pub fn topics(&self) -> impl Iterator<Item = (&'static str, &'static str)> + '_ {
        TOPICS.into_iter().filter(|(id, _)| !is_added(id) || self.has_topic(id))
    }

    pub fn value(&self, key: &str) -> Result<Option<String>> {
        self.db.query_row("SELECT value FROM settings WHERE key = ?1", [key], |r| r.get(0)).optional()
    }

    pub fn set_value(&self, key: &str, value: &str) -> Result<()> {
        self.db.execute("INSERT OR REPLACE INTO settings VALUES (?1, ?2)", [key, value])?;
        Ok(())
    }

    pub fn settings(&self) -> &Settings {
        &self.settings
    }

    pub fn save_settings(&mut self, settings: Settings) -> std::result::Result<(), String> {
        settings.check()?;
        let before = std::mem::replace(&mut self.settings, settings);
        self.store_settings().map_err(|e| {
            self.settings = before;
            format!("Không lưu được cài đặt: {e}")
        })
    }

    fn store_settings(&self) -> Result<()> {
        self.set_value("settings", &serde_json::json!(self.settings).to_string())
    }

    /// True until the learner has picked a level or answered a card.
    pub fn needs_welcome(&self) -> Result<bool> {
        self.db.query_row(
            "SELECT NOT EXISTS (SELECT 1 FROM answers)
                AND NOT EXISTS (SELECT 1 FROM settings WHERE key IN ('settings', 'level'))",
            [],
            |r| r.get(0),
        )
    }

    /// Stop scheduled visits until then; None resumes them.
    pub fn pause(&self, until: Option<NaiveDateTime>) -> Result<()> {
        self.set_value("paused_until", &until.map_or(String::new(), stamp))
    }

    pub fn paused_until(&self, now: NaiveDateTime) -> Result<Option<NaiveDateTime>> {
        let until = self.value("paused_until")?;
        Ok(until.and_then(|t| NaiveDateTime::parse_from_str(&t, STAMP).ok()).filter(|t| *t > now))
    }

    /// (new words, reviews) answered on this day.
    pub fn today(&self, now: NaiveDateTime) -> Result<(i64, i64)> {
        self.db.query_row(
            "SELECT COALESCE(SUM(is_new), 0), COALESCE(SUM(1 - is_new), 0) FROM answers WHERE at >= ?1 AND at < ?2",
            [stamp(day_start(now.date())), stamp(day_start(now.date() + Duration::days(1)))],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )
    }

    /// Whether the cat should come now. Claims the slot, so each slot fires once.
    pub fn claim_visit(&self, now: NaiveDateTime) -> Result<bool> {
        let minute = now.num_seconds_from_midnight() as i64 / 60;
        let slot = (minute - self.settings.start).div_euclid(self.settings.interval);
        if !(0..self.settings.slots()).contains(&slot) || self.paused_until(now)?.is_some() {
            return Ok(false);
        }
        let start = self.settings.slot_time(now.date(), slot);
        if now < start || now >= start + Duration::minutes(GRACE_MINUTES) {
            return Ok(false);
        }
        // Compare times, not slot numbers: those shift when the timetable is edited
        if self.value("last_visit")?.is_some_and(|last| last >= stamp(start)) {
            return Ok(false);
        }
        self.set_value("last_visit", &stamp(now))?;
        Ok(true)
    }

    /// Choose the next card. A visit the user asked for ignores the daily limit.
    pub fn next_card(&self, now: NaiveDateTime, asked: bool) -> Result<Option<Card>> {
        let backlog: i64 =
            self.db.query_row("SELECT COUNT(*) FROM progress WHERE due <= ?1", [stamp(now)], |r| r.get(0))?;
        let (new_today, _) = self.today(now)?;
        let last_was_new = self
            .db
            .query_row("SELECT is_new FROM answers ORDER BY at DESC, id DESC LIMIT 1", [], |r| r.get(0))
            .optional()?
            .unwrap_or(false);

        // With a full day of reviews waiting, add no new words until they are cleared
        let allow_new = backlog < self.settings.slots() && (asked || new_today < self.settings.new_per_day);
        // Alternate new words and reviews while both are waiting
        if allow_new && (backlog == 0 || !last_was_new) {
            if let Some(card) = self.new_card(now.date())? {
                return Ok(Some(card));
            }
        }
        // When asked with nothing due, practise whatever comes up soonest
        self.review_card(if asked { None } else { Some(now) })
    }

    fn new_card(&self, date: NaiveDate) -> Result<Option<Card>> {
        let Settings { level, topics, .. } = &self.settings;
        let topic = self.settings.topic_of(date).0;
        let mut seen = self.db.prepare("SELECT 1 FROM progress WHERE word = ?1")?;
        let mut other_topic = None;
        for word in self.words.iter().filter(|w| (w.level == level || is_added(w.topic)) && topics.iter().any(|t| t == w.topic)) {
            if other_topic.is_some() && word.topic != topic || seen.exists([&word.word])? {
                continue;
            }
            if word.topic == topic {
                return Ok(Some(Card { word: word.clone(), review: false }));
            }
            other_topic = Some(word);
        }
        Ok(other_topic.map(|word| Card { word: word.clone(), review: false }))
    }

    fn review_card(&self, due_by: Option<NaiveDateTime>) -> Result<Option<Card>> {
        let limit = due_by.map_or("9999".into(), stamp);
        let mut query = self.db.prepare("SELECT word FROM progress WHERE due <= ?1 ORDER BY due, rowid")?;
        for name in query.query_map([limit], |r| r.get::<_, String>(0))? {
            let name = name?;
            // A word may have been dropped from the list by an app update
            if let Some(word) = self.words.iter().find(|w| w.word == name) {
                return Ok(Some(Card { word: word.clone(), review: true }));
            }
        }
        Ok(None)
    }

    pub fn overview(&self, now: NaiveDateTime) -> Result<Overview> {
        let (new_today, reviews_today) = self.today(now)?;
        let week = (0..7)
            .rev()
            .map(|ago| self.today(now - Duration::days(ago)).map(|(new, reviews)| new + reviews))
            .collect::<Result<_>>()?;
        let mut seen = self.db.prepare("SELECT 1 FROM progress WHERE word = ?1")?;
        let mut topics = Vec::new();
        for (id, name) in self.topics() {
            let (mut met, mut total) = (0, 0);
            for word in self.words.iter().filter(|w| w.topic == id && (w.level == self.settings.level || is_added(id))) {
                total += 1;
                met += usize::from(seen.exists([&word.word])?);
            }
            topics.push(TopicProgress { id, name, met, total });
        }
        Ok(Overview {
            needs_welcome: self.needs_welcome()?,
            level: self.settings.level.clone(),
            topic: self.settings.topic_of(now.date()).1,
            new_today,
            new_per_day: self.settings.new_per_day,
            reviews_today,
            week,
            topics,
        })
    }

    /// Every word met so far, the most overdue first.
    pub fn flashcards(&self, now: NaiveDateTime) -> Result<Vec<Flashcard>> {
        let mut query =
            self.db.prepare("SELECT word, box = 0, COALESCE(due <= ?1, 0) FROM progress ORDER BY due IS NULL, due, rowid")?;
        let rows = query.query_map([stamp(now)], |r| Ok((r.get::<_, String>(0)?, r.get(1)?, r.get(2)?)))?;
        let mut cards = Vec::new();
        for row in rows {
            let (name, hard, due) = row?;
            if let Some(word) = self.words.iter().find(|w| w.word == name) {
                let topic = TOPICS.iter().find(|(id, _)| *id == word.topic).map_or("", |(_, name)| name);
                cards.push(Flashcard { word: word.clone(), topic, due, hard });
            }
        }
        Ok(cards)
    }

    /// An answer from the flashcards. Knowing a word before its review is due
    /// proves little, so that never pushes the next review further away.
    pub fn practise(&mut self, word: &str, remembered: bool, now: NaiveDateTime) -> Result<()> {
        let due: Option<Option<String>> =
            self.db.query_row("SELECT due FROM progress WHERE word = ?1", [word], |r| r.get(0)).optional()?;
        match due {
            None => Ok(()), // only words already met can be practised
            Some(due) if !remembered || due.as_ref().is_some_and(|d| *d <= stamp(now)) => {
                self.answer(word, remembered, now)
            }
            Some(_) => self
                .db
                .execute(
                    "INSERT INTO answers (word, at, remembered, is_new, uid) VALUES (?1, ?2, 1, 0, lower(hex(randomblob(16))))",
                    [word, &stamp(now)],
                )
                .map(drop),
        }
    }

    pub fn answer(&mut self, word: &str, remembered: bool, now: NaiveDateTime) -> Result<()> {
        // The learner may have deleted it while it was on screen
        if !self.words.iter().any(|w| w.word == word) {
            return Ok(());
        }
        let tx = self.db.transaction()?;
        let before: Option<i64> =
            tx.query_row("SELECT box FROM progress WHERE word = ?1", [word], |r| r.get(0)).optional()?;
        let level = if remembered { before.unwrap_or(0) + 1 } else { 0 };
        let due = if remembered {
            INTERVALS.get(level as usize - 1).map(|days| day_start(now.date() + Duration::days(*days)))
        } else {
            Some(now + Duration::hours(RETRY_HOURS))
        };
        tx.execute(
            &format!("INSERT OR REPLACE INTO progress (word, box, due, changed) VALUES (?1, ?2, ?3, {})", shared::UTC_NOW),
            params![word, level, due.map(stamp)],
        )?;
        tx.execute(
            "INSERT INTO answers (word, at, remembered, is_new, uid) VALUES (?1, ?2, ?3, ?4, lower(hex(randomblob(16))))",
            params![word, stamp(now), remembered, before.is_none()],
        )?;
        tx.commit()
    }
}

fn day_start(date: NaiveDate) -> NaiveDateTime {
    date.and_time(NaiveTime::MIN)
}

/// Sortable text, so SQLite can compare times.
const STAMP: &str = "%Y-%m-%d %H:%M:%S";

fn stamp(time: NaiveDateTime) -> String {
    time.format(STAMP).to_string()
}

#[cfg(test)]
mod tests {
    use super::*;

    pub fn study() -> Study {
        Study::new(Connection::open_in_memory().unwrap()).unwrap()
    }
    pub fn at(day: u32, hour: u32, minute: u32) -> NaiveDateTime {
        NaiveDate::from_ymd_opt(2027, 1, day).unwrap().and_hms_opt(hour, minute, 0).unwrap()
    }
    /// Every minute of a day, returning the visit times.
    fn visits(s: &Study, day: NaiveDate) -> Vec<NaiveDateTime> {
        (0..1440).map(|m| day_start(day) + Duration::minutes(m)).filter(|t| s.claim_visit(*t).unwrap()).collect()
    }

    #[test]
    fn word_list_is_complete() {
        let words = built_in_words();
        let mut per_group = HashMap::new();
        for w in &words {
            *per_group.entry((w.level, w.topic)).or_insert(0) += 1;
        }
        assert_eq!(per_group.len(), 30);
        assert!(per_group.values().all(|n| *n == 30), "{per_group:?}");
        assert!(per_group.keys().all(|(_, t)| TOPICS.iter().any(|(id, _)| id == t)));
        assert_eq!(words.iter().map(|w| &w.word).collect::<HashSet<_>>().len(), 900);
    }

    #[test]
    fn visits_are_spread_over_working_hours() {
        let s = study();
        for d in 1..=28 {
            let v = visits(&s, at(d, 0, 0).date());
            assert_eq!(v.len(), 16);
            assert!(v[0] >= at(d, 9, 0) && v[15] < at(d, 17, 0));
            assert!(v.windows(2).all(|p| (20..=40).contains(&(p[1] - p[0]).num_minutes())), "{v:?}");
        }
    }

    #[test]
    fn waking_from_sleep_does_not_queue_visits() {
        let s = study();
        let (a, b) = (at(4, 13, 0), at(4, 13, 30));
        let after: Vec<_> = (0..30).map(|m| a + Duration::minutes(m)).filter(|t| s.claim_visit(*t).unwrap()).collect();
        assert_eq!(after.len(), 1); // the whole morning was missed, still one visit
        assert!(after[0] < b);
        assert!(!s.claim_visit(after[0]).unwrap()); // restarting in the same slot
    }

    #[test]
    fn intervals_grow_and_a_miss_starts_over() {
        let mut s = study();
        let due = |s: &Study| -> Option<String> {
            s.db.query_row("SELECT due FROM progress WHERE word = 'deadline'", [], |r| r.get(0)).unwrap()
        };
        let mut now = at(1, 10, 0);
        for days in INTERVALS {
            s.answer("deadline", true, now).unwrap();
            let next = day_start(now.date() + Duration::days(days));
            assert_eq!(due(&s), Some(stamp(next)));
            now = next + Duration::hours(10);
        }
        s.answer("deadline", false, now).unwrap();
        assert_eq!(due(&s), Some(stamp(now + Duration::hours(2))));
        for _ in 0..6 {
            s.answer("deadline", true, now).unwrap();
        }
        assert_eq!(due(&s), None);
    }

    #[test]
    fn new_words_follow_topic_level_and_daily_limit() {
        let mut s = study();
        s.save_settings(Settings { level: "B2".into(), ..Settings::default() }).unwrap();
        let now = at(5, 10, 0);
        for _ in 0..8 {
            let c = s.next_card(now, false).unwrap().unwrap();
            assert!(!c.review && c.word.level == "B2" && c.word.topic == s.settings().topic_of(now.date()).0);
            s.answer(&c.word.word, true, now).unwrap();
        }
        assert!(s.next_card(now, false).unwrap().is_none());
        assert!(s.next_card(now, true).unwrap().is_some());
        assert_eq!(s.today(now).unwrap(), (8, 0));
        assert_eq!(s.today(at(6, 10, 0)).unwrap(), (0, 0));
    }

    #[test]
    fn custom_timetable_is_respected() {
        for (start, end, interval) in [(300, 1440, 20), (480, 720, 45), (1080, 1320, 120), (600, 660, 60)] {
            let mut s = study();
            s.save_settings(Settings { start, end, interval, ..Settings::default() }).unwrap();
            for d in 1..=14 {
                let v = visits(&s, at(d, 0, 0).date());
                assert_eq!(v.len() as i64, (end - start) / interval, "{start}-{end} every {interval}");
                let day = day_start(at(d, 0, 0).date());
                assert!(v.iter().all(|t| (start..end).contains(&(*t - day).num_minutes())));
            }
        }
    }

    #[test]
    fn editing_the_timetable_midday_does_not_repeat_a_visit() {
        let mut s = study();
        let first = (0..60).map(|m| at(4, 10, 0) + Duration::minutes(m)).find(|t| s.claim_visit(*t).unwrap()).unwrap();
        s.save_settings(Settings { start: 8 * 60, ..Settings::default() }).unwrap();
        assert!(!s.claim_visit(first).unwrap());
    }

    #[test]
    fn pausing_stops_scheduled_visits_only() {
        let s = study();
        s.pause(Some(at(5, 0, 0))).unwrap();
        assert!(visits(&s, at(4, 0, 0).date()).is_empty());
        assert!(s.next_card(at(4, 10, 0), true).unwrap().is_some());
        assert_eq!(visits(&s, at(5, 0, 0).date()).len(), 16);
        s.pause(Some(at(7, 0, 0))).unwrap();
        s.pause(None).unwrap();
        assert_eq!(visits(&s, at(6, 0, 0).date()).len(), 16);
    }

    #[test]
    fn every_level_can_be_taught() {
        for level in LEVELS {
            let mut s = study();
            s.save_settings(Settings { level: level.into(), ..Settings::default() }).unwrap();
            let card = s.next_card(at(5, 10, 0), true).unwrap().unwrap();
            assert!(!card.review && card.word.level == level);
            s.answer(&card.word.word, true, at(5, 10, 0)).unwrap();
            let o = s.overview(at(5, 11, 0)).unwrap();
            assert_eq!((o.new_today, o.topics.iter().map(|t| t.total).sum::<usize>()), (1, 150));
        }
    }

    #[test]
    fn only_chosen_topics_are_taught() {
        let mut s = study();
        s.save_settings(Settings { topics: vec!["travel".into()], ..Settings::default() }).unwrap();
        for _ in 0..30 {
            let c = s.next_card(at(5, 10, 0), true).unwrap().unwrap();
            assert!(!c.review && c.word.topic == "travel");
            s.answer(&c.word.word, true, at(5, 10, 0)).unwrap();
        }
        assert!(s.next_card(at(5, 10, 0), true).unwrap().unwrap().review);
    }

    #[test]
    fn settings_are_checked_and_kept() {
        let file = std::env::temp_dir().join(format!("catlish-test-{}.db", std::process::id()));
        let open = || Study::new(Connection::open(&file).unwrap()).unwrap();
        let mut s = open();
        assert!(s.needs_welcome().unwrap());
        let good = Settings { level: "B2".into(), new_per_day: 5, interval: 60, ..Settings::default() };
        for bad in [
            Settings { topics: vec![], ..good.clone() },
            Settings { topics: vec!["sport".into()], ..good.clone() },
            Settings { level: "D1".into(), ..good.clone() },
            Settings { interval: 0, ..good.clone() },
            Settings { end: good.start, ..good.clone() },
            Settings { character: "dog".into(), ..good.clone() },
            Settings { boss_name: "  ".into(), ..good.clone() },
            Settings { mood: 3, ..good.clone() },
        ] {
            assert!(s.save_settings(bad).is_err());
        }
        assert_eq!(*s.settings(), Settings::default());
        s.save_settings(good.clone()).unwrap();
        drop(s);
        let s = open();
        assert_eq!(*s.settings(), good);
        assert!(!s.needs_welcome().unwrap());
        drop(s); // Windows does not delete an open file
        std::fs::remove_file(&file).unwrap();
    }

    #[test]
    fn settings_from_before_the_boss_still_load() {
        let s = study();
        s.set_value("settings", r#"{"level":"C1","new_per_day":10,"topics":["work"],"start":540,"end":1020,"interval":30}"#).unwrap();
        let s = Study::new(s.db).unwrap();
        assert_eq!((s.settings().level.as_str(), s.settings().new_per_day), ("C1", 10));
        assert_eq!(s.settings().host_name(), "Anh Hồ");
        assert_eq!(Settings { character: "cat".into(), ..Settings::default() }.host_name(), "mèo");
        let boss = Settings { character: "boss".into(), boss_name: " Anh Ba ".into(), ..Settings::default() };
        assert_eq!(boss.host_name(), "Anh Ba");
    }

    #[test]
    fn flashcards_count_only_when_due() {
        let mut s = study();
        let row = |s: &Study| -> (i64, Option<String>) {
            s.db.query_row("SELECT box, due FROM progress WHERE word = 'deadline'", [], |r| Ok((r.get(0)?, r.get(1)?)))
                .unwrap()
        };
        assert!(s.flashcards(at(1, 10, 0)).unwrap().is_empty());
        s.practise("deadline", true, at(1, 10, 0)).unwrap(); // never met: ignored
        assert_eq!(s.today(at(1, 10, 0)).unwrap(), (0, 0));

        s.answer("deadline", true, at(1, 10, 0)).unwrap();
        let early = row(&s);
        s.practise("deadline", true, at(1, 11, 0)).unwrap();
        assert_eq!(row(&s), early);
        assert_eq!(s.today(at(1, 11, 0)).unwrap(), (1, 1));
        assert!(!s.flashcards(at(1, 11, 0)).unwrap()[0].due);

        assert!(s.flashcards(at(2, 9, 0)).unwrap()[0].due);
        s.practise("deadline", true, at(2, 9, 0)).unwrap();
        assert_eq!(row(&s), (2, Some(stamp(at(5, 0, 0)))));

        s.practise("deadline", false, at(3, 9, 0)).unwrap();
        assert_eq!(row(&s), (0, Some(stamp(at(3, 11, 0)))));
        assert!(s.flashcards(at(3, 9, 0)).unwrap()[0].hard);
    }

    #[test]
    fn overview_counts_days_and_topics() {
        let mut s = study();
        assert!(s.overview(at(9, 12, 0)).unwrap().needs_welcome);
        s.answer("application", true, at(3, 10, 0)).unwrap(); // six days ago: still in the week
        s.answer("client", true, at(2, 10, 0)).unwrap(); // seven days ago: not
        s.answer("destination", true, at(9, 10, 0)).unwrap();
        s.answer("destination", true, at(9, 11, 0)).unwrap();
        s.answer("negotiate", true, at(9, 11, 0)).unwrap(); // other level
        let o = s.overview(at(9, 12, 0)).unwrap();
        assert_eq!(o.week, [1, 0, 0, 0, 0, 0, 3]);
        assert_eq!((o.new_today, o.reviews_today, o.needs_welcome), (2, 1, false));
        let met: Vec<_> = o.topics.iter().map(|t| (t.met, t.total)).collect();
        assert_eq!(met, [(2, 30), (1, 30), (0, 30), (0, 30), (0, 30)]);
    }

    #[test]
    fn a_skipped_word_comes_back() {
        let s = study();
        let first = s.next_card(at(5, 10, 0), false).unwrap().unwrap();
        assert_eq!(first.word.word, s.next_card(at(5, 10, 30), false).unwrap().unwrap().word.word);
    }

    /// Prints the real learning pace: cargo test pace -- --nocapture
    #[test]
    fn pace() {
        for recall in [100u32, 85] {
            let mut s = study();
            let (mut dice, mut log, mut worst) = (7u32, Vec::new(), 0i64);
            for day in 0..150 {
                let date = at(1, 0, 0).date() + Duration::days(day);
                for t in visits(&s, date) {
                    if let Some(c) = s.next_card(t, false).unwrap() {
                        dice = dice.wrapping_mul(1103515245).wrapping_add(12345);
                        s.answer(&c.word.word, (dice >> 16) % 100 < recall, t).unwrap();
                    }
                }
                let seen: i64 = s.db.query_row("SELECT COUNT(*) FROM progress", [], |r| r.get(0)).unwrap();
                let late: i64 = s
                    .db
                    .query_row("SELECT COUNT(*) FROM progress WHERE due <= ?1", [stamp(day_start(date))], |r| r.get(0))
                    .unwrap();
                worst = worst.max(late);
                if [6, 13, 29, 59, 89, 149].contains(&day) {
                    log.push((day + 1, seen));
                }
            }
            println!("recall {recall}%: (day, words met) {log:?}, most reviews overdue: {worst}");
            assert!(worst <= 2 * s.settings().slots(), "reviews pile up: {worst}");
        }
    }
}
