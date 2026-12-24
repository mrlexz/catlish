//! This computer's side of the shared database: what still has to be sent, what
//! came back, and the company's words. No network here; see cloud.rs.

use super::{own::Import, *};

/// Rows per request in each list; the server takes up to 1000.
const BATCH: usize = 500;

/// Points in time that are compared between computers are UTC, not local.
pub(super) const UTC_NOW: &str = "strftime('%Y-%m-%dT%H:%M:%fZ', 'now')";

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Progress {
    word: String,
    #[serde(rename = "box")]
    level: i64,
    due: Option<String>,
    changed: String,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Answer {
    uid: String,
    word: String,
    at: String,
    remembered: bool,
    is_new: bool,
}

#[derive(Debug, Default, Serialize, Deserialize)]
pub struct Batch {
    pub progress: Vec<Progress>,
    pub answers: Vec<Answer>,
}

impl Batch {
    pub fn is_empty(&self) -> bool {
        self.progress.is_empty() && self.answers.is_empty()
    }
}

#[derive(Clone, Debug, PartialEq, Deserialize)]
pub struct CompanyWord {
    w: String,
    mean: String,
    ex: String,
    ipa: String,
    col: String,
}

pub(super) fn create_tables(db: &Connection) -> Result<()> {
    db.execute_batch(
        "CREATE TABLE IF NOT EXISTS company_words (
             word TEXT PRIMARY KEY COLLATE NOCASE,
             mean TEXT NOT NULL,
             ex   TEXT NOT NULL,
             ipa  TEXT NOT NULL,
             col  TEXT NOT NULL
         );",
    )?;
    // Databases from before 0.3 lack these columns; what they hold still has to be sent
    if !db.prepare("SELECT 1 FROM pragma_table_info('answers') WHERE name = 'uid'")?.exists([])? {
        db.execute_batch(
            "BEGIN;
             ALTER TABLE answers ADD COLUMN uid TEXT;
             ALTER TABLE answers ADD COLUMN sent INTEGER NOT NULL DEFAULT 0;
             UPDATE answers SET uid = lower(hex(randomblob(16)));
             ALTER TABLE progress ADD COLUMN changed TEXT;
             ALTER TABLE progress ADD COLUMN sent INTEGER NOT NULL DEFAULT 0;
             UPDATE progress SET changed = COALESCE(
                 (SELECT strftime('%Y-%m-%dT%H:%M:%fZ', MAX(at), 'utc') FROM answers WHERE answers.word = progress.word),
                 '2000-01-01T00:00:00.000Z');
             COMMIT;",
        )?;
    }
    db.execute_batch("CREATE UNIQUE INDEX IF NOT EXISTS answers_uid ON answers(uid);")
}

impl Study {
    /// The next things to send, oldest first.
    pub fn unsent(&self) -> Result<Batch> {
        let progress = self
            .db
            .prepare("SELECT word, box, due, changed FROM progress WHERE NOT sent ORDER BY changed LIMIT ?1")?
            .query_map([BATCH], |r| Ok(Progress { word: r.get(0)?, level: r.get(1)?, due: r.get(2)?, changed: r.get(3)? }))?
            .collect::<Result<_>>()?;
        let answers = self
            .db
            .prepare("SELECT uid, word, at, remembered, is_new FROM answers WHERE NOT sent ORDER BY id LIMIT ?1")?
            .query_map([BATCH], |r| {
                Ok(Answer { uid: r.get(0)?, word: r.get(1)?, at: r.get(2)?, remembered: r.get(3)?, is_new: r.get(4)? })
            })?
            .collect::<Result<_>>()?;
        Ok(Batch { progress, answers })
    }

    /// Note what was sent and take in what came back, all or nothing.
    /// Returns whether anything here changed.
    pub fn exchanged(&mut self, sent: &Batch, received: &Batch, cursor: i64) -> Result<bool> {
        let tx = self.db.transaction()?;
        let mut news = 0;
        for p in &sent.progress {
            // Answered again in the meantime: that version still has to go
            tx.execute("UPDATE progress SET sent = 1 WHERE word = ?1 AND changed = ?2", [&p.word, &p.changed])?;
        }
        for a in &sent.answers {
            tx.execute("UPDATE answers SET sent = 1 WHERE uid = ?1", [&a.uid])?;
        }
        for p in &received.progress {
            news += tx.execute(
                "INSERT INTO progress (word, box, due, changed, sent) VALUES (?1, ?2, ?3, ?4, 1)
                 ON CONFLICT (word) DO UPDATE SET box = ?2, due = ?3, changed = ?4, sent = 1 WHERE ?4 > changed",
                params![p.word, p.level, p.due, p.changed],
            )?;
        }
        for a in &received.answers {
            news += tx.execute(
                "INSERT INTO answers (uid, word, at, remembered, is_new, sent) VALUES (?1, ?2, ?3, ?4, ?5, 1)
                 ON CONFLICT (uid) DO NOTHING",
                params![a.uid, a.word, a.at, a.remembered, a.is_new],
            )?;
        }
        tx.execute("INSERT OR REPLACE INTO settings VALUES ('cursor', ?1)", [cursor.to_string()])?;
        tx.commit()?;
        Ok(news > 0)
    }

    pub fn cursor(&self) -> Result<i64> {
        Ok(self.value("cursor")?.and_then(|c| c.parse().ok()).unwrap_or(0))
    }

    /// The progress here belongs to one account. Signing in to another one
    /// starts from that account's progress; the first keeps its own online.
    pub fn belongs_to(&mut self, account: &str) -> std::result::Result<(), String> {
        let failed = |e| format!("Không mở được dữ liệu trên máy: {e}");
        let owner = self.value("owner").map_err(failed)?;
        if owner.as_deref() == Some(account) {
            return Ok(());
        }
        if owner.is_some() && !self.unsent().map_err(failed)?.is_empty() {
            return Err("Máy này còn kết quả chưa đồng bộ của tài khoản trước. Đăng nhập lại tài khoản đó một lần rồi đổi.".into());
        }
        let mut change = || {
            let tx = self.db.transaction()?;
            if owner.is_some() {
                tx.execute_batch("DELETE FROM progress; DELETE FROM answers;")?;
            }
            tx.execute("INSERT OR REPLACE INTO settings VALUES ('owner', ?1), ('cursor', '0')", [account])?;
            tx.commit()
        };
        change().map_err(failed)
    }

    /// Replace the company's words. Returns whether that changed anything.
    pub fn set_company_words(&mut self, words: &[CompanyWord]) -> Result<bool> {
        let same = self.words.iter().filter(|w| w.topic == COMPANY).count() == words.len() && {
            let mut query = self.db.prepare("SELECT word, mean, ex, ipa, col FROM company_words ORDER BY rowid")?;
            let old = query
                .query_map([], |r| Ok(CompanyWord { w: r.get(0)?, mean: r.get(1)?, ex: r.get(2)?, ipa: r.get(3)?, col: r.get(4)? }))?
                .collect::<Result<Vec<_>>>()?;
            old == words
        };
        if same {
            return Ok(false);
        }
        let had_some = self.has_topic(COMPANY);
        let tx = self.db.transaction()?;
        tx.execute("DELETE FROM company_words", [])?;
        for w in words {
            tx.execute("INSERT OR IGNORE INTO company_words VALUES (?1, ?2, ?3, ?4, ?5)", [&w.w, &w.mean, &w.ex, &w.ipa, &w.col])?;
        }
        tx.commit()?;
        self.reload_words()?;
        // The company's words are taught from the day they arrive; anyone may switch them off after that
        self.topic_came_or_went(COMPANY, had_some)?;
        Ok(true)
    }

    pub fn company_words(&self) -> impl Iterator<Item = &Word> {
        self.words_of(COMPANY)
    }

    /// Read a CSV file for the company's words, without storing anything here.
    pub fn read_company_file(&self, text: &str) -> std::result::Result<(Import, serde_json::Value), String> {
        let (words, skipped) = own::parse(text);
        if words.is_empty() {
            return Err(own::nothing_usable(&skipped));
        }
        let known: HashSet<String> = self.words_of(COMPANY).map(|w| w.word.to_lowercase()).collect();
        let updated = words.iter().filter(|w| known.contains(&w.word.to_lowercase())).count();
        if known.len() + words.len() - updated > own::MAX_WORDS {
            return Err(format!("Bộ từ của công ty chỉ chứa được {} từ.", own::MAX_WORDS));
        }
        // Progress is stored by spelling, so keep the built-in one
        let spelling: HashMap<String, &str> = self.words.iter().map(|w| (w.word.to_lowercase(), w.word.as_str())).collect();
        let all = words
            .iter()
            .map(|w| {
                let word = spelling.get(&w.word.to_lowercase()).copied().unwrap_or(&w.word);
                serde_json::json!({ "w": word, "mean": w.mean, "ex": w.ex, "ipa": w.ipa, "col": w.col })
            })
            .collect();
        let added = words.len() - updated;
        Ok((Import { sample: words.into_iter().take(4).collect(), added, updated, skipped }, all))
    }
}

#[cfg(test)]
mod tests {
    use super::super::tests::{at, study};
    use super::*;

    /// What the server does with one member's data, in a few lines.
    fn meet(from: &mut Study, to: &mut Study) -> bool {
        let batch = from.unsent().unwrap();
        from.exchanged(&batch, &Batch::default(), 1).unwrap();
        to.exchanged(&Batch::default(), &batch, 1).unwrap()
    }
    fn company(words: &[(&str, &str)]) -> Vec<CompanyWord> {
        words.iter().map(|(w, mean)| CompanyWord { w: w.to_string(), mean: mean.to_string(), ex: String::new(), ipa: String::new(), col: String::new() }).collect()
    }

    #[test]
    fn two_computers_end_up_the_same() {
        let (mut a, mut b) = (study(), study());
        a.answer("deadline", true, at(1, 9, 0)).unwrap();
        a.answer("client", false, at(1, 9, 5)).unwrap();
        assert!(meet(&mut a, &mut b));
        assert!(a.unsent().unwrap().is_empty() && b.unsent().unwrap().is_empty());
        assert_eq!(b.today(at(1, 12, 0)).unwrap(), (2, 0));
        assert_eq!(b.flashcards(at(1, 12, 0)).unwrap().len(), 2);
        // Going on with the same word on the other computer
        std::thread::sleep(std::time::Duration::from_millis(5));
        b.answer("deadline", true, at(2, 9, 0)).unwrap();
        assert!(meet(&mut b, &mut a));
        let row = |s: &Study| s.db.query_row("SELECT box, due FROM progress WHERE word = 'deadline'", [], |r| Ok((r.get::<_, i64>(0)?, r.get::<_, String>(1)?))).unwrap();
        assert_eq!(row(&a), (2, "2027-01-05 00:00:00".into()));
        assert_eq!(row(&a), row(&b));
        // The same news twice is no news
        let again = Batch { progress: vec![], answers: vec![] };
        assert!(!a.exchanged(&Batch::default(), &again, 2).unwrap());
        assert_eq!(a.cursor().unwrap(), 2);
    }

    #[test]
    fn an_answer_during_the_exchange_is_not_lost() {
        let mut s = study();
        s.answer("deadline", true, at(1, 9, 0)).unwrap();
        let sent = s.unsent().unwrap();
        std::thread::sleep(std::time::Duration::from_millis(5));
        s.answer("deadline", false, at(1, 9, 1)).unwrap();
        // The older version coming back must not undo the newer one either
        s.exchanged(&sent, &sent, 1).unwrap();
        let left = s.unsent().unwrap();
        assert_eq!((left.progress.len(), left.progress[0].level, left.answers.len()), (1, 0, 1));
    }

    #[test]
    fn old_databases_are_sent_too() {
        let db = Connection::open_in_memory().unwrap();
        db.execute_batch(
            "CREATE TABLE progress (word TEXT PRIMARY KEY, box INTEGER NOT NULL, due TEXT);
             CREATE TABLE answers (id INTEGER PRIMARY KEY, word TEXT NOT NULL, at TEXT NOT NULL, remembered INTEGER NOT NULL, is_new INTEGER NOT NULL);
             INSERT INTO progress VALUES ('deadline', 1, '2026-01-06 00:00:00'), ('client', 1, NULL);
             INSERT INTO answers (word, at, remembered, is_new) VALUES ('deadline', '2026-01-05 09:00:00', 1, 1), ('deadline', '2026-01-05 12:00:00', 1, 0);",
        )
        .unwrap();
        let s = Study::new(db).unwrap();
        let batch = s.unsent().unwrap();
        assert_eq!((batch.progress.len(), batch.answers.len()), (2, 2));
        assert!(batch.progress[1].changed.starts_with("2026-01-0") && batch.progress[1].changed.ends_with("00.000Z"));
        assert!(batch.answers[0].uid.len() == 32 && batch.answers[0].uid != batch.answers[1].uid);
        // Opening it once more changes nothing
        let s = Study::new(s.db).unwrap();
        assert_eq!(s.unsent().unwrap().answers, batch.answers);
    }

    #[test]
    fn accounts_do_not_mix() {
        let mut s = study();
        s.answer("deadline", true, at(1, 9, 0)).unwrap();
        s.belongs_to("an").unwrap(); // what was learned before signing in joins the account
        assert_eq!(s.unsent().unwrap().answers.len(), 1);
        assert!(s.belongs_to("binh").is_err());
        let sent = s.unsent().unwrap();
        s.exchanged(&sent, &Batch::default(), 7).unwrap();
        s.belongs_to("an").unwrap();
        assert_eq!(s.cursor().unwrap(), 7);
        s.belongs_to("binh").unwrap();
        assert_eq!((s.cursor().unwrap(), s.flashcards(at(1, 9, 0)).unwrap().len()), (0, 0));
    }

    #[test]
    fn company_words_are_a_topic_for_everyone() {
        let mut s = study();
        assert!(!s.set_company_words(&[]).unwrap());
        assert!(s.set_company_words(&company(&[("onboarding", "hội nhập"), ("client", "đối tác")])).unwrap());
        assert!(!s.set_company_words(&company(&[("onboarding", "hội nhập"), ("client", "đối tác")])).unwrap());
        assert!(s.settings().topics.iter().any(|t| t == COMPANY));
        // They replace a built-in word, and the learner's own replace them
        let mean = |s: &Study| s.words.iter().filter(|w| w.word.eq_ignore_ascii_case("client")).map(|w| w.mean.clone()).collect::<Vec<_>>();
        assert_eq!(mean(&s), ["đối tác"]);
        s.import("Client,khách của tôi", true).unwrap();
        assert_eq!(mean(&s), ["khách của tôi"]);
        s.remove_own(None).unwrap();
        // Switched off by the learner: an update leaves it off
        let settings = Settings { topics: vec!["work".into()], ..s.settings().clone() };
        s.save_settings(settings).unwrap();
        s.set_company_words(&company(&[("onboarding", "hội nhập")])).unwrap();
        assert_eq!(s.settings().topics, ["work"]);
        // Only this topic chosen, and then the company clears it
        s.save_settings(Settings { topics: vec![COMPANY.into()], ..Settings::default() }).unwrap();
        let card = s.next_card(at(1, 9, 0), true).unwrap().unwrap();
        assert_eq!(card.word.word, "onboarding");
        s.answer("onboarding", true, at(1, 9, 0)).unwrap();
        s.set_company_words(&[]).unwrap();
        assert_eq!(s.settings().topics, Settings::default().topics);
        assert!(s.next_card(at(1, 9, 0), true).unwrap().is_some());
        // Its progress waits, should the word come back
        s.set_company_words(&company(&[("onboarding", "hội nhập")])).unwrap();
        assert_eq!(s.flashcards(at(1, 9, 0)).unwrap().len(), 1);
    }

    #[test]
    fn company_files_are_only_read() {
        let mut s = study();
        s.set_company_words(&company(&[("onboarding", "hội nhập")])).unwrap();
        let (found, words) = s.read_company_file("Onboarding,hoà nhập\nCLIENT,khách\nOKR,mục tiêu").unwrap();
        assert_eq!((found.added, found.updated), (2, 1));
        assert_eq!((&words[0]["w"], &words[1]["w"], &words[2]["w"]), (&"onboarding".into(), &"client".into(), &"OKR".into()));
        assert!(s.read_company_file(",").is_err());
        assert_eq!(s.words_of(COMPANY).count(), 1);
    }
}
