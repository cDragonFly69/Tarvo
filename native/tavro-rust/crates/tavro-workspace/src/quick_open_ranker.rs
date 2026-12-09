use icu_collator::{Collator, CollatorBorrowed, options::CollatorOptions};
use icu_locale::locale;
use std::cmp::Ordering;
use unicode_normalization::UnicodeNormalization;

pub const QUICK_OPEN_QUERY_MAX_BYTES: usize = 2 * 1024;

#[derive(Debug, Clone)]
struct QueryTerm {
    text_utf8: String,
    text_utf16: Vec<u16>,
    without_separators_utf8: Option<String>,
    without_separators_utf16: Option<Vec<u16>>,
    is_ascii: bool,
}

#[derive(Debug, Clone)]
struct RankedResult {
    path: String,
    score: i64,
    input_index: u64,
}

pub struct QuickOpenPathRanker {
    terms: Option<Vec<QueryTerm>>,
    limit: usize,
    retained: Vec<RankedResult>,
    input_index: u64,
    match_count: u64,
    collator: CollatorBorrowed<'static>,
}

impl QuickOpenPathRanker {
    pub fn new(query: &str, limit: usize) -> Self {
        let collator = Collator::try_new(locale!("en-u-kn-true").into(), CollatorOptions::default())
            .expect("bundled ICU 'en-u-kn-true' collator with numeric ordering");

        let terms = if limit == 0 || query.len() > QUICK_OPEN_QUERY_MAX_BYTES {
            None
        } else {
            Some(normalize_quick_open_query(query))
        };

        Self {
            terms,
            limit,
            retained: Vec::with_capacity(limit.min(256)),
            input_index: 0,
            match_count: 0,
            collator,
        }
    }

    pub fn consider(&mut self, path: &str) {
        let idx = self.input_index;
        self.input_index += 1;
        let Some(terms) = &self.terms else {
            return;
        };
        let score = if path.is_ascii() && terms.iter().all(|t| t.is_ascii) {
            score_ascii_path(terms, path)
        } else {
            score_unicode_path(terms, path)
        };
        let Some(score) = score else {
            return;
        };
        self.match_count += 1;
        if self.retained.len() == self.limit && score > self.retained[0].score {
            return;
        }
        let candidate = RankedResult {
            path: path.to_owned(),
            score,
            input_index: idx,
        };
        self.retain_top_result(candidate);
    }

    pub fn finish(mut self) -> (Vec<String>, u64) {
        let collator = &self.collator;
        self.retained
            .sort_by(|a, b| compare_ranked(collator, a, b));
        let paths = self.retained.into_iter().map(|r| r.path).collect();
        (paths, self.match_count)
    }

    fn retain_top_result(&mut self, candidate: RankedResult) {
        if self.retained.len() == self.limit
            && compare_ranked(&self.collator, &candidate, &self.retained[0]) != Ordering::Less
        {
            return;
        }
        if self.retained.len() < self.limit {
            self.retained.push(candidate);
            let start = self.retained.len() - 1;
            self.sift_up(start);
            return;
        }
        self.retained[0] = candidate;
        self.sift_down();
    }

    fn sift_up(&mut self, mut index: usize) {
        while index > 0 {
            let parent = (index - 1) / 2;
            if compare_ranked(&self.collator, &self.retained[index], &self.retained[parent])
                != Ordering::Greater
            {
                return;
            }
            self.retained.swap(index, parent);
            index = parent;
        }
    }

    fn sift_down(&mut self) {
        let mut index = 0;
        let len = self.retained.len();
        loop {
            let left = index * 2 + 1;
            if left >= len {
                return;
            }
            let right = left + 1;
            let worse = if right < len
                && compare_ranked(&self.collator, &self.retained[right], &self.retained[left])
                    == Ordering::Greater
            {
                right
            } else {
                left
            };
            if compare_ranked(&self.collator, &self.retained[worse], &self.retained[index])
                != Ordering::Greater
            {
                return;
            }
            self.retained.swap(index, worse);
            index = worse;
        }
    }
}

pub fn compare_file_names(collator: &CollatorBorrowed<'static>, a: &str, b: &str) -> Ordering {
    let primary = collator.compare(a, b);
    if primary != Ordering::Equal {
        return primary;
    }
    cmp_utf16(a, b)
}

fn compare_ranked(
    collator: &CollatorBorrowed<'static>,
    a: &RankedResult,
    b: &RankedResult,
) -> Ordering {
    a.score
        .cmp(&b.score)
        .then_with(|| compare_file_names(collator, &a.path, &b.path))
        .then_with(|| a.input_index.cmp(&b.input_index))
}

fn cmp_utf16(a: &str, b: &str) -> Ordering {
    a.encode_utf16().cmp(b.encode_utf16())
}

fn compose_nfc(text: &str) -> String {
    if text.is_ascii() {
        text.to_owned()
    } else {
        text.nfc().collect()
    }
}

fn normalize_quick_open_query(query: &str) -> Vec<QueryTerm> {
    let trimmed = query.trim();
    let replaced = trimmed.replace('\\', "/");
    let lower = compose_nfc(&replaced.to_lowercase());
    let mut unique: Vec<String> = Vec::new();
    for part in lower.split_whitespace() {
        if !part.is_empty() && !unique.iter().any(|existing| existing == part) {
            unique.push(part.to_owned());
        }
    }
    unique.sort_by(|a, b| cmp_utf16(a, b));
    unique
        .into_iter()
        .map(|text_utf8| {
            let without_separators_utf8 = if text_utf8.contains('-') || text_utf8.contains('_') {
                Some(text_utf8.replace(['-', '_'], ""))
            } else {
                None
            };
            let is_ascii = text_utf8.is_ascii();
            let text_utf16 = text_utf8.encode_utf16().collect();
            let without_separators_utf16 = without_separators_utf8
                .as_ref()
                .map(|s| s.encode_utf16().collect());
            QueryTerm {
                text_utf8,
                text_utf16,
                without_separators_utf8,
                without_separators_utf16,
                is_ascii,
            }
        })
        .collect()
}

// --- ASCII fast path (zero UTF-16 conversion, byte offset == JS UTF-16 offset) ---

fn ascii_identifier_boundaries(search_path: &[u8]) -> Option<Vec<usize>> {
    let mut boundaries: Option<Vec<usize>> = None;
    for index in 1..search_path.len() {
        if !search_path[index].is_ascii_uppercase() {
            continue;
        }
        let prev = search_path[index - 1];
        if prev.is_ascii_lowercase()
            || prev.is_ascii_digit()
            || (prev.is_ascii_uppercase()
                && search_path
                    .get(index + 1)
                    .is_some_and(|next| next.is_ascii_lowercase()))
        {
            boundaries.get_or_insert_with(Vec::new).push(index);
        }
    }
    boundaries
}

fn has_boundary(boundaries: Option<&[usize]>, idx: usize) -> bool {
    boundaries.is_some_and(|b| b.binary_search(&idx).is_ok())
}

fn score_ascii_path(terms: &[QueryTerm], path: &str) -> Option<i64> {
    let bytes = path.as_bytes();
    let has_backslash = bytes.contains(&b'\\');
    let has_upper = bytes.iter().any(|b| b.is_ascii_uppercase());

    let mut search_buf: Vec<u8> = Vec::new();
    let search_bytes: &[u8] = if has_backslash {
        search_buf.reserve(bytes.len());
        for &b in bytes {
            search_buf.push(if b == b'\\' { b'/' } else { b });
        }
        &search_buf
    } else {
        bytes
    };

    let boundaries = if has_upper {
        ascii_identifier_boundaries(search_bytes)
    } else {
        None
    };

    let mut lower_buf: Vec<u8> = Vec::with_capacity(search_bytes.len());
    for &b in search_bytes {
        lower_buf.push(b.to_ascii_lowercase());
    }
    let lower_path = lower_buf.as_slice();
    let name_end = if lower_path.last() == Some(&b'/') {
        lower_path.len() - 1
    } else {
        lower_path.len()
    };
    let filename_start_idx = match memchr::memrchr(b'/', &lower_path[..name_end]) {
        Some(pos) => pos + 1,
        None => 0,
    };
    let lower_filename = &lower_path[filename_start_idx..name_end];

    let mut total_score = 0_i64;
    for term in terms {
        let q = term.text_utf8.as_bytes();
        let mut term_score = fuzzy_match_ascii(q, lower_path, lower_filename, None, None, 0);
        if term_score.is_none()
            && let Some(no_sep) = term.without_separators_utf8.as_deref()
        {
            let no_sep_bytes = no_sep.as_bytes();
            let filename_start = last_slash_before(lower_path, lower_path.len().saturating_sub(2));
            let parent_start = last_slash_before(lower_path, filename_start.saturating_sub(2));
            let fallback = fuzzy_match_ascii(
                q,
                lower_path,
                lower_filename,
                Some(no_sep_bytes),
                boundaries.as_deref(),
                0,
            )
            .or_else(|| {
                fuzzy_match_ascii(
                    q,
                    lower_path,
                    lower_filename,
                    Some(no_sep_bytes),
                    boundaries.as_deref(),
                    filename_start,
                )
            })
            .or_else(|| {
                fuzzy_match_ascii(
                    q,
                    lower_path,
                    lower_filename,
                    Some(no_sep_bytes),
                    boundaries.as_deref(),
                    parent_start,
                )
            })
            .or_else(|| {
                fuzzy_match_ascii(no_sep_bytes, lower_path, lower_filename, None, None, 0)?;
                match_separator_alternatives_ascii(q, lower_path, boundaries.as_deref())
            });
            term_score = fallback.map(|s| s + 10);
        }
        total_score += term_score?;
    }
    Some(total_score)
}

fn last_slash_before(haystack: &[u8], max_idx: usize) -> usize {
    if haystack.is_empty() {
        return 0;
    }
    let end = (max_idx + 1).min(haystack.len());
    match memchr::memrchr(b'/', &haystack[..end]) {
        Some(pos) => pos + 1,
        None => 0,
    }
}

fn find_byte_from(haystack: &[u8], needle: u8, start: usize) -> Option<usize> {
    if start >= haystack.len() {
        return None;
    }
    memchr::memchr(needle, &haystack[start..]).map(|offset| start + offset)
}

fn slice_contains(haystack: &[u8], needle: &[u8]) -> bool {
    if needle.is_empty() {
        return true;
    }
    if needle.len() > haystack.len() {
        return false;
    }
    let first = needle[0];
    let mut start = 0;
    while let Some(pos) = memchr::memchr(first, &haystack[start..]) {
        let abs = start + pos;
        if abs + needle.len() > haystack.len() {
            return false;
        }
        if &haystack[abs..abs + needle.len()] == needle {
            return true;
        }
        start = abs + 1;
    }
    false
}

fn filename_contains_separator_variant_ascii(filename: &[u8], query: &[u8]) -> bool {
    if query.len() > filename.len() {
        return false;
    }
    for start in 0..=(filename.len() - query.len()) {
        let mut matched = true;
        for offset in 0..query.len() {
            let expected = query[offset];
            let actual = filename[start + offset];
            if expected != actual
                && !((expected == b'-' || expected == b'_')
                    && (actual == b'-' || actual == b'_' || actual == b' '))
            {
                matched = false;
                break;
            }
        }
        if matched {
            return true;
        }
    }
    false
}

fn fuzzy_match_ascii(
    query: &[u8],
    lower_path: &[u8],
    lower_filename: &[u8],
    query_without_separators: Option<&[u8]>,
    boundaries: Option<&[usize]>,
    search_start: usize,
) -> Option<i64> {
    let equivalent_separators = query_without_separators.is_some();
    let mut qi = 0;
    let mut score = 0_i64;
    let mut last_match_idx: isize = -1;

    while qi < query.len() {
        let next = if last_match_idx == -1 {
            search_start
        } else {
            (last_match_idx + 1) as usize
        };
        let qch = query[qi];
        let mut ti = find_byte_from(lower_path, qch, next);
        if equivalent_separators && (qch == b'-' || qch == b'_') {
            for sep in *b"-_ " {
                if let Some(alt) = find_byte_from(lower_path, sep, next)
                    && ti.is_none_or(|cur| alt < cur)
                {
                    ti = Some(alt);
                }
            }
            if last_match_idx >= 0 && ti != Some(next) && has_boundary(boundaries, next) {
                score += 2;
                qi += 1;
                continue;
            }
        }
        let ti = ti?;
        let gap = if last_match_idx == -1 {
            0
        } else {
            ti as i64 - last_match_idx as i64 - 1
        };
        score += gap;
        let before = if ti > 0 { lower_path[ti - 1] } else { 0 };
        if before == b'/'
            || before == b'.'
            || before == b'-'
            || (equivalent_separators && before == b'_')
        {
            score -= 5;
        }
        last_match_idx = ti as isize;
        qi += 1;
    }

    let filename_hit = if let Some(no_sep) = query_without_separators {
        filename_contains_separator_variant_ascii(lower_filename, query)
            || slice_contains(lower_filename, no_sep)
    } else {
        slice_contains(lower_filename, query)
    };
    if filename_hit {
        score -= 100;
    }
    Some(score)
}

fn match_separator_alternatives_ascii(
    query: &[u8],
    path: &[u8],
    boundaries: Option<&[usize]>,
) -> Option<i64> {
    if boundaries.is_none_or(|b| b.is_empty())
        && !path.iter().any(|&b| b == b'-' || b == b'_' || b == b' ')
    {
        return None;
    }
    const INF: i64 = i64::MAX / 4;
    let mut previous = vec![INF; path.len() + 1];
    let mut current = vec![INF; path.len() + 1];
    previous[0] = 0;
    for &qch in query {
        current.fill(INF);
        let separator = qch == b'-' || qch == b'_';
        let mut best = INF;
        for (ti, &actual) in path.iter().enumerate() {
            if ti > 0 && previous[ti] < INF {
                best = best.min(previous[ti] - ti as i64);
            }
            let matches = if separator {
                actual == b'-' || actual == b'_' || actual == b' '
            } else {
                actual == qch
            };
            if matches {
                let candidate_best = if best < INF { best + ti as i64 } else { INF };
                let prefix = previous[0].min(candidate_best);
                if prefix < INF {
                    let boundary_bonus = if ti > 0
                        && matches!(path[ti - 1], b'/' | b'.' | b'-' | b'_')
                    {
                        5
                    } else {
                        0
                    };
                    current[ti + 1] = current[ti + 1].min(prefix - boundary_bonus);
                }
            }
            if separator && ti > 0 && previous[ti] < INF && has_boundary(boundaries, ti) {
                current[ti] = current[ti].min(previous[ti] + 2);
            }
        }
        std::mem::swap(&mut previous, &mut current);
    }
    let best_score = previous.into_iter().min().unwrap_or(INF);
    (best_score < INF).then_some(best_score)
}

// --- Unicode UTF-16 exact-parity path ---

fn unicode_identifier_boundaries(search_path: &str) -> Option<Vec<usize>> {
    let units: Vec<u16> = search_path.encode_utf16().collect();
    let mut boundaries = Vec::new();
    let mut lower_offset = 0_usize;
    for index in 0..units.len() {
        let u = units[index];
        let is_ascii_upper = (0x41..=0x5A).contains(&u);
        if index > 0 && is_ascii_upper {
            let prev = units[index - 1];
            let prev_lower_or_digit =
                (0x61..=0x7A).contains(&prev) || (0x30..=0x39).contains(&prev);
            let prev_upper_next_lower = (0x41..=0x5A).contains(&prev)
                && units
                    .get(index + 1)
                    .is_some_and(|next| (0x61..=0x7A).contains(next));
            if prev_lower_or_digit || prev_upper_next_lower {
                boundaries.push(lower_offset);
            }
        }
        if let Some(ch) = char::from_u32(u32::from(u)) {
            let lower_len: usize = ch.to_lowercase().map(char::len_utf16).sum();
            lower_offset += lower_len;
        } else {
            lower_offset += 1;
        }
    }
    if boundaries.is_empty() {
        None
    } else {
        boundaries.sort_unstable();
        boundaries.dedup();
        Some(boundaries)
    }
}

fn score_unicode_path(terms: &[QueryTerm], path: &str) -> Option<i64> {
    let slashed = if path.contains('\\') {
        path.replace('\\', "/")
    } else {
        path.to_owned()
    };
    let search_path = compose_nfc(&slashed);
    let lower_path_str = compose_nfc(&search_path.to_lowercase());
    let lower_path: Vec<u16> = lower_path_str.encode_utf16().collect();
    let boundaries = if search_path.bytes().any(|b| b.is_ascii_uppercase()) {
        unicode_identifier_boundaries(&search_path)
    } else {
        None
    };

    let slash = b'/' as u16;
    let name_end = if lower_path.last() == Some(&slash) {
        lower_path.len() - 1
    } else {
        lower_path.len()
    };
    let filename_start_idx = lower_path[..name_end]
        .iter()
        .rposition(|&u| u == slash)
        .map_or(0, |p| p + 1);
    let lower_filename = &lower_path[filename_start_idx..name_end];

    let mut total_score = 0_i64;
    for term in terms {
        let q = term.text_utf16.as_slice();
        let mut term_score = fuzzy_match_u16(q, &lower_path, lower_filename, None, None, 0);
        if term_score.is_none()
            && let Some(no_sep) = term.without_separators_utf16.as_deref()
        {
            let filename_start = last_slash_before_u16(&lower_path, lower_path.len().saturating_sub(2));
            let parent_start = last_slash_before_u16(&lower_path, filename_start.saturating_sub(2));
            let fallback = fuzzy_match_u16(
                q,
                &lower_path,
                lower_filename,
                Some(no_sep),
                boundaries.as_deref(),
                0,
            )
            .or_else(|| {
                fuzzy_match_u16(
                    q,
                    &lower_path,
                    lower_filename,
                    Some(no_sep),
                    boundaries.as_deref(),
                    filename_start,
                )
            })
            .or_else(|| {
                fuzzy_match_u16(
                    q,
                    &lower_path,
                    lower_filename,
                    Some(no_sep),
                    boundaries.as_deref(),
                    parent_start,
                )
            })
            .or_else(|| {
                fuzzy_match_u16(no_sep, &lower_path, lower_filename, None, None, 0)?;
                match_separator_alternatives_u16(q, &lower_path, boundaries.as_deref())
            });
            term_score = fallback.map(|s| s + 10);
        }
        total_score += term_score?;
    }
    Some(total_score)
}

fn last_slash_before_u16(haystack: &[u16], max_idx: usize) -> usize {
    if haystack.is_empty() {
        return 0;
    }
    let end = (max_idx + 1).min(haystack.len());
    haystack[..end]
        .iter()
        .rposition(|&u| u == b'/' as u16)
        .map_or(0, |p| p + 1)
}

fn find_u16_from(haystack: &[u16], needle: u16, start: usize) -> Option<usize> {
    if start >= haystack.len() {
        return None;
    }
    haystack[start..]
        .iter()
        .position(|&u| u == needle)
        .map(|o| start + o)
}

fn slice_contains_u16(haystack: &[u16], needle: &[u16]) -> bool {
    if needle.is_empty() {
        return true;
    }
    if needle.len() > haystack.len() {
        return false;
    }
    haystack.windows(needle.len()).any(|w| w == needle)
}

fn filename_contains_separator_variant_u16(filename: &[u16], query: &[u16]) -> bool {
    if query.len() > filename.len() {
        return false;
    }
    let dash = b'-' as u16;
    let under = b'_' as u16;
    let space = b' ' as u16;
    for start in 0..=(filename.len() - query.len()) {
        let mut matched = true;
        for offset in 0..query.len() {
            let expected = query[offset];
            let actual = filename[start + offset];
            if expected != actual
                && !((expected == dash || expected == under)
                    && (actual == dash || actual == under || actual == space))
            {
                matched = false;
                break;
            }
        }
        if matched {
            return true;
        }
    }
    false
}

fn fuzzy_match_u16(
    query: &[u16],
    lower_path: &[u16],
    lower_filename: &[u16],
    query_without_separators: Option<&[u16]>,
    boundaries: Option<&[usize]>,
    search_start: usize,
) -> Option<i64> {
    let equivalent_separators = query_without_separators.is_some();
    let dash = b'-' as u16;
    let under = b'_' as u16;
    let space = b' ' as u16;
    let slash = b'/' as u16;
    let dot = b'.' as u16;

    let mut qi = 0;
    let mut score = 0_i64;
    let mut last_match_idx: isize = -1;

    while qi < query.len() {
        let next = if last_match_idx == -1 {
            search_start
        } else {
            (last_match_idx + 1) as usize
        };
        let qch = query[qi];
        let mut ti = find_u16_from(lower_path, qch, next);
        if equivalent_separators && (qch == dash || qch == under) {
            for sep in [dash, under, space] {
                if let Some(alt) = find_u16_from(lower_path, sep, next)
                    && ti.is_none_or(|cur| alt < cur)
                {
                    ti = Some(alt);
                }
            }
            if last_match_idx >= 0 && ti != Some(next) && has_boundary(boundaries, next) {
                score += 2;
                qi += 1;
                continue;
            }
        }
        let ti = ti?;
        let gap = if last_match_idx == -1 {
            0
        } else {
            ti as i64 - last_match_idx as i64 - 1
        };
        score += gap;
        let before = if ti > 0 { lower_path[ti - 1] } else { 0 };
        if before == slash
            || before == dot
            || before == dash
            || (equivalent_separators && before == under)
        {
            score -= 5;
        }
        last_match_idx = ti as isize;
        qi += 1;
    }

    let filename_hit = if let Some(no_sep) = query_without_separators {
        filename_contains_separator_variant_u16(lower_filename, query)
            || slice_contains_u16(lower_filename, no_sep)
    } else {
        slice_contains_u16(lower_filename, query)
    };
    if filename_hit {
        score -= 100;
    }
    Some(score)
}

fn match_separator_alternatives_u16(
    query: &[u16],
    path: &[u16],
    boundaries: Option<&[usize]>,
) -> Option<i64> {
    let dash = b'-' as u16;
    let under = b'_' as u16;
    let space = b' ' as u16;
    let slash = b'/' as u16;
    let dot = b'.' as u16;
    if boundaries.is_none_or(|b| b.is_empty())
        && !path.iter().any(|&u| u == dash || u == under || u == space)
    {
        return None;
    }
    const INF: i64 = i64::MAX / 4;
    let mut previous = vec![INF; path.len() + 1];
    let mut current = vec![INF; path.len() + 1];
    previous[0] = 0;
    for &qch in query {
        current.fill(INF);
        let separator = qch == dash || qch == under;
        let mut best = INF;
        for (ti, &actual) in path.iter().enumerate() {
            if ti > 0 && previous[ti] < INF {
                best = best.min(previous[ti] - ti as i64);
            }
            let matches = if separator {
                actual == dash || actual == under || actual == space
            } else {
                actual == qch
            };
            if matches {
                let candidate_best = if best < INF { best + ti as i64 } else { INF };
                let prefix = previous[0].min(candidate_best);
                if prefix < INF {
                    let boundary_bonus = if ti > 0
                        && (path[ti - 1] == slash
                            || path[ti - 1] == dot
                            || path[ti - 1] == dash
                            || path[ti - 1] == under)
                    {
                        5
                    } else {
                        0
                    };
                    current[ti + 1] = current[ti + 1].min(prefix - boundary_bonus);
                }
            }
            if separator && ti > 0 && previous[ti] < INF && has_boundary(boundaries, ti) {
                current[ti] = current[ti].min(previous[ti] + 2);
            }
        }
        std::mem::swap(&mut previous, &mut current);
    }
    let best_score = previous.into_iter().min().unwrap_or(INF);
    (best_score < INF).then_some(best_score)
}
