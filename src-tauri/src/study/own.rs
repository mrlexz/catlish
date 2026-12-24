//! The learner's own words, read from a CSV file. They form a topic of their
//! own, taught at every level.

use super::*;

const MAX_WORDS: usize = 2000;
const COLUMNS: usize = 5;
/// Longest text per column, in characters, so that every card fits the screen.
const MAX_LENGTH: [usize; COLUMNS] = [60, 120, 200, 60, 160];
/// Column titles understood in the first row. Without them the order is this one.
const TITLES: [&[&str]; COLUMNS] = [
    &["word", "từ", "từ vựng", "từ tiếng anh", "tiếng anh", "english", "term", "front"],
    &["meaning", "nghĩa", "mean", "nghĩa tiếng việt", "tiếng việt", "vietnamese", "definition", "back"],
    &["example", "ví dụ", "câu ví dụ", "sentence"],
    &["ipa", "phiên âm", "pronunciation"],
    &["collocations", "cụm từ", "collocation", "cụm từ hay dùng", "phrases"],
];

/// What a file holds, shown before it is added.
#[derive(Debug, Serialize)]
pub struct Import {
    /// The first few words, to check that the columns are right.
    sample: Vec<Word>,
    /// Words not in the learner's own list yet.
    added: usize,
    /// Words already in it, whose content is replaced.
    updated: usize,
    skipped: Vec<Skipped>,
}

#[derive(Debug, PartialEq, Serialize)]
struct Skipped {
    line: u64,
    reason: String,
}

/// Excel writes commas or semicolons depending on the region, other apps write
/// tabs. The right one is found on the most lines.
fn separator(text: &str) -> u8 {
    let lines_with = |separator: char| {
        text.lines()
            .filter(|line| {
                let mut quoted = false;
                line.chars().any(|c| {
                    quoted ^= c == '"';
                    !quoted && c == separator
                })
            })
            .count()
    };
    // On a tie the last one wins, so the more telling ones come last
    [',', ';', '\t'].into_iter().max_by_key(|c| lines_with(*c)).unwrap_or(',') as u8
}

/// The words in a file and the lines that hold none.
fn parse(text: &str) -> (Vec<Word>, Vec<Skipped>) {
    let text = text.trim_start_matches('\u{feff}');
    let mut reader = csv::ReaderBuilder::new()
        .delimiter(separator(text))
        .has_headers(false)
        .flexible(true)
        .trim(csv::Trim::All)
        .from_reader(text.as_bytes());

    let mut order: [Option<usize>; COLUMNS] = std::array::from_fn(Some);
    let (mut words, mut skipped) = (Vec::<Word>::new(), Vec::new());
    let mut lines = HashMap::new();
    for (row, record) in reader.records().enumerate() {
        // The text is valid UTF-8 and rows may differ in length, so nothing else can fail
        let Ok(record) = record else { continue };
        if row == 0 {
            let titles = TITLES.map(|names| record.iter().position(|cell| names.contains(&cell.to_lowercase().as_str())));
            if titles[0].is_some() && titles[1].is_some() {
                order = titles;
                continue;
            }
        }
        if record.iter().all(str::is_empty) {
            continue;
        }
        let line = record.position().map_or(0, |p| p.line());
        let cells = order.map(|column| {
            let cell = column.and_then(|c| record.get(c)).unwrap_or("");
            cell.split_whitespace().collect::<Vec<_>>().join(" ")
        });
        let reason = if !cells[0].chars().any(|c| c.is_ascii_alphabetic()) {
            Some("thiếu từ tiếng Anh".into())
        } else if cells[1].is_empty() {
            Some("thiếu nghĩa".into())
        } else if let Some(i) = (0..COLUMNS).find(|i| cells[*i].chars().count() > MAX_LENGTH[*i]) {
            Some(format!("cột “{}” dài quá {} ký tự", TITLES[i][1], MAX_LENGTH[i]))
        } else {
            lines.get(&cells[0].to_lowercase()).map(|first| format!("trùng với dòng {first}"))
        };
        if let Some(reason) = reason {
            skipped.push(Skipped { line, reason });
            continue;
        }
        lines.insert(cells[0].to_lowercase(), line);
        let [word, mean, ex, ipa, col] = cells;
        words.push(Word { level: "", topic: OWN, word, ipa, mean, ex, col });
    }
    (words, skipped)
}

impl Study {
    /// Read a CSV file, and add its words when `save` is set.
    pub fn import(&mut self, text: &str, save: bool) -> std::result::Result<Import, String> {
        let (mut words, skipped) = parse(text);
        if words.is_empty() {
            let first = skipped.first().map_or(String::new(), |s| format!(" Dòng {}: {}.", s.line, s.reason));
            return Err(format!("File này không có từ nào dùng được.{first}"));
        }
        // Progress is stored by spelling, so keep the one already in use
        let known: HashMap<_, _> = self.words.iter().map(|w| (w.word.to_lowercase(), w)).collect();
        let mut updated = 0;
        for word in &mut words {
            if let Some(same) = known.get(&word.word.to_lowercase()) {
                updated += usize::from(same.topic == OWN);
                word.word.clone_from(&same.word);
            }
        }
        let added = words.len() - updated;
        if self.own_words().count() + added > MAX_WORDS {
            return Err(format!("Bộ từ của bạn chỉ chứa được {MAX_WORDS} từ."));
        }
        if save {
            self.add_own(&words).map_err(|e| format!("Không lưu được từ: {e}"))?;
        }
        words.truncate(4);
        Ok(Import { sample: words, added, updated, skipped })
    }

    fn add_own(&mut self, words: &[Word]) -> Result<()> {
        let tx = self.db.transaction()?;
        for w in words {
            tx.execute(
                "INSERT INTO own_words (word, mean, ex, ipa, col) VALUES (?1, ?2, ?3, ?4, ?5)
                 ON CONFLICT (word) DO UPDATE SET mean = ?2, ex = ?3, ipa = ?4, col = ?5",
                [&w.word, &w.mean, &w.ex, &w.ipa, &w.col],
            )?;
        }
        tx.commit()?;
        self.reload_words()?;
        // Adding words is asking to be taught them
        if !self.settings.topics.iter().any(|t| t == OWN) {
            self.settings.topics.push(OWN.into());
            self.store_settings()?;
        }
        Ok(())
    }

    pub fn own_words(&self) -> impl Iterator<Item = &Word> {
        self.words.iter().filter(|w| w.topic == OWN)
    }

    /// Remove one word, or all of them. Progress is kept for words that the
    /// built-in list has too, as those are still taught.
    pub fn remove_own(&mut self, word: Option<&str>) -> Result<()> {
        let removed: Vec<String> =
            self.own_words().filter(|w| word.is_none_or(|name| w.word == name)).map(|w| w.word.clone()).collect();
        let built_in: HashSet<String> = built_in_words().into_iter().map(|w| w.word).collect();
        let tx = self.db.transaction()?;
        for name in &removed {
            tx.execute("DELETE FROM own_words WHERE word = ?1", [name])?;
            if !built_in.contains(name) {
                tx.execute("DELETE FROM progress WHERE word = ?1", [name])?;
            }
        }
        tx.commit()?;
        self.reload_words()?;
        if self.own_words().next().is_none() {
            self.settings.topics.retain(|t| t != OWN);
            if self.settings.topics.is_empty() {
                self.settings.topics = Settings::default().topics;
            }
            self.store_settings()?;
        }
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::super::tests::{at, study};
    use super::*;

    fn read(text: &str) -> Vec<(String, String, String)> {
        parse(text).0.into_iter().map(|w| (w.word, w.mean, w.ex)).collect()
    }
    fn row(word: &str, mean: &str, ex: &str) -> (String, String, String) {
        (word.into(), mean.into(), ex.into())
    }

    #[test]
    fn reads_what_excel_and_others_write() {
        let expected = [row("break the ice", "phá băng, làm quen", "He broke the ice."), row("tidy", "gọn gàng", "")];
        for text in [
            "break the ice,\"phá băng, làm quen\",He broke the ice.\ntidy,gọn gàng",
            "\u{feff}break the ice;phá băng, làm quen;He broke the ice.\r\ntidy;gọn gàng;\r\n;;\r\n",
            "Word\tMeaning\tExample\nbreak the ice\tphá băng, làm quen\tHe broke the ice.\ntidy\tgọn gàng\t\n\n",
            "Ví dụ,Nghĩa,Từ\nHe broke the ice.,\"phá băng, làm quen\",break the ice\n,gọn gàng,  tidy ",
        ] {
            assert_eq!(read(text), expected, "{text}");
        }
        // A few semicolons inside the meanings do not make it a semicolon file
        assert_eq!(read("run,chạy; điều hành\ntidy,gọn gàng")[0], row("run", "chạy; điều hành", ""));
    }

    #[test]
    fn unusable_lines_are_reported() {
        let (words, skipped) = parse(&format!("tidy,gọn\n123,số\nempty\nTidy,sạch\nlong,{}\nneat,ngăn nắp", "x".repeat(121)));
        assert_eq!(words.len(), 2);
        let found: Vec<_> = skipped.iter().map(|s| (s.line, s.reason.as_str())).collect();
        assert_eq!(
            found,
            [(2, "thiếu từ tiếng Anh"), (3, "thiếu nghĩa"), (4, "trùng với dòng 1"), (5, "cột “nghĩa” dài quá 120 ký tự")]
        );
        assert!(study().import("", false).is_err());
    }

    #[test]
    fn own_words_are_taught_and_removed() {
        let mut s = study();
        let file = "Deadline,hạn của tôi\ntidy,gọn gàng";
        assert_eq!(s.import(file, false).unwrap().added, 2);
        assert_eq!(s.own_words().count(), 0); // only looked at
        s.import(file, true).unwrap();
        assert_eq!(s.import("TIDY,ngăn nắp\nneat,gọn", true).unwrap().updated, 1);
        assert_eq!(s.own_words().count(), 3);
        assert_eq!(s.words.iter().filter(|w| w.word.eq_ignore_ascii_case("deadline")).count(), 1);

        s.save_settings(Settings { topics: vec![OWN.into()], ..Settings::default() }).unwrap();
        let mut taught = Vec::new();
        for _ in 0..3 {
            let card = s.next_card(at(5, 10, 0), true).unwrap().unwrap();
            assert!(!card.review);
            s.answer(&card.word.word, true, at(5, 10, 0)).unwrap();
            taught.push((card.word.word, card.word.mean));
        }
        taught.sort();
        let expected = [("deadline", "hạn của tôi"), ("neat", "gọn"), ("tidy", "ngăn nắp")];
        assert_eq!(taught, expected.map(|(w, m)| (w.to_string(), m.to_string())));
        assert_eq!(s.overview(at(5, 11, 0)).unwrap().topics.last().unwrap().met, 3);

        s.remove_own(Some("tidy")).unwrap();
        assert_eq!(s.flashcards(at(5, 11, 0)).unwrap().len(), 2);
        s.remove_own(None).unwrap();
        // The built-in word is back with its progress, and there is something to teach again
        let left = s.flashcards(at(5, 11, 0)).unwrap();
        assert_eq!((left.len(), left[0].word.mean.as_str()), (1, "hạn chót"));
        assert_eq!(s.settings().topics, Settings::default().topics);
        assert_eq!(s.overview(at(5, 11, 0)).unwrap().topics.len(), 5);
        // Answering a card that was deleted while on screen leaves nothing behind
        s.answer("tidy", true, at(5, 12, 0)).unwrap();
        assert_eq!(s.flashcards(at(5, 12, 0)).unwrap().len(), 1);
    }

    #[test]
    fn own_words_survive_a_restart() {
        let file = std::env::temp_dir().join(format!("catlish-own-{}.db", std::process::id()));
        let open = || Study::new(Connection::open(&file).unwrap()).unwrap();
        open().import("tidy,gọn gàng", true).unwrap();
        let s = open();
        assert_eq!(s.own_words().count(), 1);
        assert!(s.settings().topics.iter().any(|t| t == OWN));
        drop(s); // Windows does not delete an open file
        std::fs::remove_file(&file).unwrap();
    }
}
