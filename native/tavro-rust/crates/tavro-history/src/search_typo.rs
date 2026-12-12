use crate::HistoryError;
use crate::search_planner::{or_expression, plan_session_search_query, quote_fts_term};
use crate::search_retrieval::SessionSearchPostings;
use crate::search_types::SessionSearchScope;
use rusqlite::{Connection, OptionalExtension};

const MIN_TERM_LENGTH: usize = 4;
const MAX_TERM_LENGTH: usize = 40;
const LENGTH_SLACK: usize = 2;
const MIN_DOC_FREQUENCY: usize = 2;
const MIN_SIMILARITY: f64 = 0.82;
const MAX_VOCABULARY_SEEKS: usize = 4000;
const MAX_VISIBILITY_PROBES: usize = 8;
const MAX_COUNTED_ROWS: usize = 64;

pub struct SessionSearchVocabularyBudget {
    remaining: usize,
}

impl Default for SessionSearchVocabularyBudget {
    fn default() -> Self {
        Self::new()
    }
}

impl SessionSearchVocabularyBudget {
    pub fn new() -> Self {
        Self {
            remaining: MAX_VOCABULARY_SEEKS,
        }
    }

    pub fn exhausted(&self) -> bool {
        self.remaining == 0
    }

    pub fn take(&mut self) -> bool {
        if self.exhausted() {
            return false;
        }
        self.remaining -= 1;
        true
    }
}

fn common_subsequence_length(a: &[u16], b: &[u16]) -> usize {
    let mut previous = vec![0usize; b.len() + 1];
    let mut current = vec![0usize; b.len() + 1];
    for &ac in a {
        for (j, &bc) in b.iter().enumerate() {
            current[j + 1] = if ac == bc {
                previous[j] + 1
            } else {
                previous[j + 1].max(current[j])
            };
        }
        std::mem::swap(&mut previous, &mut current);
    }
    previous[b.len()]
}

fn similarity(a_units: &[u16], b: &str) -> f64 {
    let b_units: Vec<u16> = b.encode_utf16().collect();
    let total = a_units.len() + b_units.len();
    if total == 0 {
        1.0
    } else {
        (2 * common_subsequence_length(a_units, &b_units)) as f64 / total as f64
    }
}

pub struct SessionSearchTypoRepair<'a> {
    db: &'a Connection,
}

impl<'a> SessionSearchTypoRepair<'a> {
    pub fn new(db: &'a Connection) -> Result<Self, HistoryError> {
        Ok(Self { db })
    }

    fn count_rows(
        &self,
        expression: &str,
        postings: &mut SessionSearchPostings<'_>,
    ) -> Result<usize, HistoryError> {
        let rows = postings.matching_up_to(expression, MAX_COUNTED_ROWS)?;
        Ok(rows.len())
    }

    pub fn correct(
        &self,
        term: &str,
        _scope: SessionSearchScope,
        postings: &mut SessionSearchPostings<'_>,
        vocabulary: &mut SessionSearchVocabularyBudget,
    ) -> Result<Option<String>, HistoryError> {
        let lowered = term.to_lowercase();
        let lowered_units: Vec<u16> = lowered.encode_utf16().collect();
        if lowered_units.len() < MIN_TERM_LENGTH || lowered_units.len() > MAX_TERM_LENGTH {
            return Ok(None);
        }
        let own_terms: Vec<String> = plan_session_search_query(term, None)
            .terms
            .into_iter()
            .filter(|spelling| spelling.to_lowercase() == lowered)
            .collect();
        let own_expression = or_expression(&own_terms);
        if self.count_rows(&own_expression, postings)? > 0 || postings.exhausted {
            return Ok(None);
        }

        let chars: Vec<char> = lowered.chars().collect();
        let p0: String = chars.iter().take(2).collect();
        let p1 = format!("{}{}", chars[1], chars[0]);
        let p2 = chars[0].to_string();
        for prefix in [p0, p1, p2] {
            if let Some(best) =
                self.best_visible(&lowered_units, chars.len(), &prefix, postings, vocabulary)?
            {
                return Ok(Some(best));
            }
        }
        Ok(None)
    }

    fn best_visible(
        &self,
        lowered_units: &[u16],
        char_len: usize,
        prefix: &str,
        postings: &mut SessionSearchPostings<'_>,
        vocabulary: &mut SessionSearchVocabularyBudget,
    ) -> Result<Option<String>, HistoryError> {
        let ranked = self.ranked(lowered_units, char_len, prefix, vocabulary)?;
        let mut counted: Vec<(String, f64, usize)> = Vec::new();
        for (term, score) in ranked.into_iter().take(MAX_VISIBILITY_PROBES) {
            let rows = self.count_rows(&quote_fts_term(&term), postings)?;
            if rows >= MIN_DOC_FREQUENCY {
                counted.push((term, score, rows));
            }
        }
        if counted.is_empty() {
            return Ok(None);
        }
        counted.sort_by(|left, right| {
            right
                .1
                .partial_cmp(&left.1)
                .unwrap_or(std::cmp::Ordering::Equal)
                .then_with(|| right.2.cmp(&left.2))
        });
        Ok(counted.into_iter().next().map(|(term, _, _)| term))
    }

    fn ranked(
        &self,
        lowered_units: &[u16],
        char_len: usize,
        prefix: &str,
        vocabulary: &mut SessionSearchVocabularyBudget,
    ) -> Result<Vec<(String, f64)>, HistoryError> {
        let candidates = self.candidates(prefix, char_len, vocabulary)?;
        let mut scored: Vec<(String, f64)> = candidates
            .into_iter()
            .map(|term| {
                let score = similarity(lowered_units, &term);
                (term, score)
            })
            .filter(|(_, score)| *score >= MIN_SIMILARITY)
            .collect();
        scored.sort_by(|left, right| {
            right
                .1
                .partial_cmp(&left.1)
                .unwrap_or(std::cmp::Ordering::Equal)
                .then_with(|| left.0.cmp(&right.0))
        });
        Ok(scored)
    }

    fn candidates(
        &self,
        prefix: &str,
        length: usize,
        vocabulary: &mut SessionSearchVocabularyBudget,
    ) -> Result<Vec<String>, HistoryError> {
        let mut stmt = self.db.prepare_cached(
            "SELECT term FROM temp.session_search_vocab WHERE term >= ? ORDER BY term LIMIT 1",
        )?;
        let mut terms = Vec::new();
        let mut next = prefix.to_string();
        let min_len = (MIN_TERM_LENGTH - 1).max(length.saturating_sub(LENGTH_SLACK));
        let max_len = length + LENGTH_SLACK;

        while vocabulary.take() {
            let term: Option<String> = stmt.query_row([&next], |row| row.get(0)).optional()?;
            let Some(term) = term else {
                break;
            };
            if !term.starts_with(prefix) {
                break;
            }
            next = format!("{term}\u{0000}");
            let term_length = term.chars().count();
            if term_length >= min_len && term_length <= max_len {
                terms.push(term);
            }
        }
        Ok(terms)
    }
}
