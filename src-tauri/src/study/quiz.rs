//! A short test on words already met.

use super::*;

const QUESTIONS: usize = 10;

#[derive(Clone, Copy, Debug, PartialEq, Serialize)]
#[serde(rename_all = "lowercase")]
enum Kind {
    /// See the word, choose its meaning.
    Meaning,
    /// See the meaning, choose the word.
    Word,
    /// Hear the word, choose its spelling.
    Listen,
    /// See the meaning and the example with a gap, type the word.
    Type,
}
const KINDS: [Kind; 4] = [Kind::Meaning, Kind::Word, Kind::Listen, Kind::Type];

#[derive(Debug, Serialize)]
pub struct Question {
    #[serde(flatten)]
    word: Word,
    kind: Kind,
    /// What to choose from; empty when typing.
    options: Vec<String>,
    right: usize,
    /// The example before and after the word, if it has the word in this very form.
    gap: Option<(String, String)>,
}

/// Small random numbers (xorshift): good enough to mix a quiz.
struct Dice(u64);

impl Dice {
    fn below(&mut self, n: usize) -> usize {
        self.0 ^= self.0 << 13;
        self.0 ^= self.0 >> 7;
        self.0 ^= self.0 << 17;
        (self.0 % n as u64) as usize
    }
    fn shuffle<T>(&mut self, list: &mut [T]) {
        for i in (1..list.len()).rev() {
            list.swap(i, self.below(i + 1));
        }
    }
}

/// Two words sharing a meaning cannot be told apart in a question.
fn same_meaning(a: &str, b: &str) -> bool {
    let parts = |text: &str| -> Vec<String> {
        // A note in brackets does not make a meaning different
        let plain: String = text.split('(').map(|p| p.split_once(')').map_or(p, |(_, rest)| rest)).collect();
        plain.split([',', ';']).map(|p| p.trim().to_lowercase()).filter(|p| !p.is_empty()).collect()
    };
    let b = parts(b);
    parts(a).iter().any(|p| b.contains(p))
}

fn gap(example: &str, word: &str) -> Option<(String, String)> {
    // ASCII case folding keeps byte positions valid in the original
    let (text, word) = (example.to_ascii_lowercase(), word.to_ascii_lowercase());
    text.match_indices(&word).map(|(at, _)| (&example[..at], &example[at + word.len()..])).find_map(|(before, after)| {
        let whole = !before.ends_with(char::is_alphanumeric) && !after.starts_with(char::is_alphanumeric);
        whole.then(|| (before.to_string(), after.to_string()))
    })
}

impl Study {
    /// Words due for review come first, then forgotten ones, then any other.
    pub fn quiz(&self, now: NaiveDateTime, seed: u64) -> Result<Vec<Question>> {
        let mut dice = Dice(seed | 1);
        let mut cards = self.flashcards(now)?;
        // Overdue ones stay in order of urgency; the sort below keeps that
        let first_not_due = cards.iter().position(|c| !c.due).unwrap_or(cards.len());
        dice.shuffle(&mut cards[first_not_due..]);
        cards.sort_by_key(|c| (!c.due, !c.hard));
        cards.truncate(QUESTIONS);
        dice.shuffle(&mut cards);
        let first = dice.below(KINDS.len());
        Ok(cards.into_iter().enumerate().map(|(i, c)| self.question(c.word, KINDS[(first + i) % KINDS.len()], &mut dice)).collect())
    }

    fn question(&self, word: Word, kind: Kind, dice: &mut Dice) -> Question {
        let gap = gap(&word.ex, &word.word);
        if kind == Kind::Type {
            return Question { word, kind, options: Vec::new(), right: 0, gap };
        }
        // Wrong answers from the same level and topic are the hardest to rule out
        let mut others: Vec<&Word> = self.words.iter().collect();
        dice.shuffle(&mut others);
        others.sort_by_key(|w| (w.level != word.level) as u8 + (w.topic != word.topic) as u8);
        let mut chosen = vec![&word];
        for other in others {
            if chosen.iter().all(|c| c.word != other.word && !same_meaning(&c.mean, &other.mean)) {
                chosen.push(other);
            }
            if chosen.len() == 4 {
                break;
            }
        }
        dice.shuffle(&mut chosen);
        let right = chosen.iter().position(|w| w.word == word.word).unwrap_or(0);
        let options = chosen.iter().map(|w| if kind == Kind::Meaning { &w.mean } else { &w.word }).cloned().collect();
        Question { word, kind, options, right, gap }
    }
}

#[cfg(test)]
mod tests {
    use super::super::tests::{at, study};
    use super::*;

    #[test]
    fn every_word_makes_fair_questions() {
        let s = study();
        let mut dice = Dice(99);
        for word in built_in_words() {
            for kind in [Kind::Meaning, Kind::Word, Kind::Listen] {
                let q = s.question(word.clone(), kind, &mut dice);
                assert_eq!(q.options.len(), 4);
                assert_eq!(q.options.iter().collect::<HashSet<_>>().len(), 4, "{:?}", q.options);
                assert_eq!(&q.options[q.right], if kind == Kind::Meaning { &word.mean } else { &word.word });
            }
        }
    }

    #[test]
    fn due_words_are_asked_first() {
        let mut s = study();
        assert!(s.quiz(at(1, 9, 0), 5).unwrap().is_empty());
        let names: Vec<String> = s.words.iter().take(30).map(|w| w.word.clone()).collect();
        for name in &names[..12] {
            s.answer(name, true, at(1, 10, 0)).unwrap(); // due on day 2
        }
        for name in &names[12..] {
            s.answer(name, true, at(3, 10, 0)).unwrap(); // due on day 4
        }
        for seed in 0..20 {
            let quiz = s.quiz(at(3, 11, 0), seed).unwrap();
            assert_eq!(quiz.len(), 10);
            assert!(quiz.iter().all(|q| names[..12].contains(&q.word.word)));
            assert!(KINDS.iter().all(|k| quiz.iter().any(|q| q.kind == *k)));
        }
        let right: HashSet<_> = (0..20).flat_map(|seed| s.quiz(at(3, 11, 0), seed).unwrap()).map(|q| q.right).collect();
        assert_eq!(right.len(), 4);
    }

    #[test]
    fn gaps_and_meanings() {
        assert_eq!(gap("Art is a start.", "art"), Some(("".into(), " is a start.".into())));
        assert_eq!(gap("A fresh start.", "art"), None);
        assert_eq!(gap("Đó là “tidy”!", "tidy"), Some(("Đó là “".into(), "”!".into())));
        assert_eq!(gap("", "tidy"), None);
        assert!(same_meaning("tỉ mỉ, kỹ lưỡng", "Kỹ lưỡng"));
        assert!(same_meaning("khách hàng (của dịch vụ)", "khách hàng"));
        assert!(!same_meaning("khách hàng", "khách"));
    }
}
