//! Numbers for the statistics page.

use super::*;

const CHART_DAYS: i64 = 30;
const HARDEST: usize = 5;

#[derive(Debug, Serialize)]
pub struct Stats {
    met: usize,
    /// Words by how well they are remembered: forgotten, fresh, firm, learned.
    memory: [usize; 4],
    /// Days in a row with at least one answer. Today only counts once it has one.
    streak: i64,
    best_streak: i64,
    /// Reviews over the chart's days: how many, and how many were remembered.
    reviews: i64,
    remembered: i64,
    /// Words to review by the end of tomorrow.
    due_soon: usize,
    /// Oldest first, today last.
    days: Vec<Day>,
    hardest: Vec<Hard>,
}

#[derive(Debug, Serialize)]
struct Day {
    date: String,
    new: i64,
    reviews: i64,
}

#[derive(Debug, Serialize)]
struct Hard {
    #[serde(flatten)]
    word: Word,
    misses: i64,
}

/// (current, longest) run of days, from days in ascending order.
fn streaks(days: &[NaiveDate], today: NaiveDate) -> (i64, i64) {
    let (mut run, mut best, mut last) = (0, 0, None);
    for day in days {
        run = if last.is_some_and(|l| *day - l == Duration::days(1)) { run + 1 } else { 1 };
        best = best.max(run);
        last = Some(*day);
    }
    let alive = last.is_some_and(|l| today - l <= Duration::days(1));
    (if alive { run } else { 0 }, best)
}

impl Study {
    pub fn stats(&self, now: NaiveDateTime) -> Result<Stats> {
        let words: HashMap<&str, &Word> = self.words.iter().map(|w| (w.word.as_str(), w)).collect();
        let soon = stamp(day_start(now.date() + Duration::days(2)));
        let (mut met, mut memory, mut due_soon) = (0, [0; 4], 0);
        let mut query = self.db.prepare("SELECT word, box, due FROM progress")?;
        let mut rows = query.query([])?;
        while let Some(row) = rows.next()? {
            if !words.contains_key(row.get::<_, String>(0)?.as_str()) {
                continue; // dropped from the list by an app update
            }
            let (level, due): (i64, Option<String>) = (row.get(1)?, row.get(2)?);
            met += 1;
            memory[match (level, &due) {
                (_, None) => 3,
                (0, _) => 0,
                (1..=2, _) => 1,
                _ => 2,
            }] += 1;
            due_soon += usize::from(due.is_some_and(|d| d < soon));
        }

        let mut days = Vec::new();
        for ago in (0..CHART_DAYS).rev() {
            let day = now - Duration::days(ago);
            let (new, reviews) = self.today(day)?;
            days.push(Day { date: day.format("%d/%m").to_string(), new, reviews });
        }
        let first = stamp(day_start(now.date() - Duration::days(CHART_DAYS - 1)));
        let remembered = self.db.query_row(
            "SELECT COUNT(*) FROM answers WHERE at >= ?1 AND NOT is_new AND remembered",
            [first],
            |r| r.get(0),
        )?;

        let mut query = self.db.prepare("SELECT DISTINCT substr(at, 1, 10) FROM answers ORDER BY 1")?;
        let active: Vec<String> = query.query_map([], |r| r.get(0))?.collect::<Result<_>>()?;
        let active: Vec<NaiveDate> = active.iter().filter_map(|d| d.parse().ok()).collect();
        let (streak, best_streak) = streaks(&active, now.date());

        // Learned words are no longer a problem, however often they were missed
        let mut query = self.db.prepare(
            "SELECT word, COUNT(*) AS misses FROM answers JOIN progress USING (word)
             WHERE NOT remembered AND NOT is_new AND due IS NOT NULL
             GROUP BY word ORDER BY misses DESC, MAX(at) DESC",
        )?;
        let mut hardest = Vec::new();
        let mut rows = query.query([])?;
        while let Some(row) = rows.next()? {
            if let Some(word) = words.get(row.get::<_, String>(0)?.as_str()) {
                hardest.push(Hard { word: (*word).clone(), misses: row.get(1)? });
            }
            if hardest.len() == HARDEST {
                break;
            }
        }
        let reviews = days.iter().map(|d| d.reviews).sum();
        Ok(Stats { met, memory, streak, best_streak, reviews, remembered, due_soon, days, hardest })
    }
}

#[cfg(test)]
mod tests {
    use super::super::tests::{at, study};
    use super::*;

    #[test]
    fn streaks_end_after_a_missed_day() {
        let days = |list: &[u32]| list.iter().map(|d| at(*d, 0, 0).date()).collect::<Vec<_>>();
        let on = |day| at(day, 0, 0).date();
        assert_eq!(streaks(&[], on(5)), (0, 0));
        assert_eq!(streaks(&days(&[1, 2, 3, 5, 6]), on(6)), (2, 3));
        assert_eq!(streaks(&days(&[1, 2, 3, 5, 6]), on(7)), (2, 3)); // still time to go on
        assert_eq!(streaks(&days(&[1, 2, 3, 5, 6]), on(8)), (0, 3));
    }

    #[test]
    fn numbers_add_up() {
        let mut s = study();
        assert_eq!(s.stats(at(9, 12, 0)).unwrap().days.len(), 30);
        for (word, remembered, day) in [
            ("deadline", true, 1), // box 1, and so on every time
            ("deadline", true, 2),
            ("deadline", true, 5),
            ("client", false, 5), // a new word cannot be forgotten yet
            ("client", false, 6),
            ("client", false, 7),
            ("negotiate", true, 7),
            ("negotiate", false, 8),
        ] {
            s.answer(word, remembered, at(day, 10, 0)).unwrap();
        }
        for _ in 0..6 {
            s.answer("application", true, at(8, 10, 0)).unwrap();
        }
        let stats = s.stats(at(8, 12, 0)).unwrap();
        assert_eq!((stats.met, stats.memory), (4, [2, 0, 1, 1]));
        assert_eq!((stats.streak, stats.best_streak), (4, 4));
        assert_eq!((stats.reviews, stats.remembered), (10, 7));
        assert_eq!(stats.due_soon, 2); // the two forgotten ones; "deadline" is due on day 12
        let last = stats.days.last().unwrap();
        assert_eq!((last.date.as_str(), last.new, last.reviews), ("08/01", 1, 6));
        let hardest: Vec<_> = stats.hardest.iter().map(|h| (h.word.word.as_str(), h.misses)).collect();
        assert_eq!(hardest, [("client", 2), ("negotiate", 1)]);
    }
}
