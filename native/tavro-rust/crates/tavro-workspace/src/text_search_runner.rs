use crate::path_policy::{
    normalize_relative_path, relative_to_search_root, resolve_search_result_path,
    to_windows_wsl_path,
};
use serde::{
    Deserialize, Deserializer, Serialize,
    de::{SeqAccess, Visitor},
};
use serde_json::value::RawValue;
use std::{
    collections::{HashMap, HashSet},
    fs,
    io::{self, BufRead, Read, Write},
    path::Path,
    process::{Child, Command, Stdio},
    sync::{
        Arc, Mutex,
        atomic::{AtomicBool, AtomicU8, Ordering},
        mpsc,
    },
    thread,
    time::Duration,
};

const MAX_REQUEST_LINE_BYTES: usize = 1024 * 1024;
const STREAM_READ_CHUNK_BYTES: usize = 64 * 1024;
const DEFAULT_SEARCH_MAX_RESULTS: usize = 2000;
const DEFAULT_TIMEOUT_MS: u64 = 15_000;
const SEARCH_SUBPROCESS_MAX_LINE_BYTES: usize = 64 * 1024 * 1024;
const MAX_LINE_CONTENT_LENGTH: usize = 500;
const MAX_SEARCH_ERROR_BYTES: usize = 4096;
const MAX_STDERR_LINE_CHARS: usize = 64 * 1024;
const RIPGREP_MISSING_CWD_EXIT_CODE: i32 = 97;

const STOP_NONE: u8 = 0;
const STOP_CANCELLED: u8 = 1;
const STOP_TIMED_OUT: u8 = 2;

#[derive(Debug, Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum TextSearchSource {
    Rg {
        program: String,
        args: Vec<String>,
        #[serde(default, rename = "waitForCancelOnStdin")]
        wait_for_cancel_on_stdin: bool,
    },
    Stdin,
    /// Only LF-terminated records count; the host commits a final fragment on clean rg exit.
    StdinFramed,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WorkspaceTextSearchRequest {
    pub root_path: String,
    pub result_root_path: String,
    #[serde(default)]
    pub max_results: Option<usize>,
    #[serde(default)]
    pub wsl_distro_for_output: Option<String>,
    #[serde(default)]
    pub skippable_path_os_errors: Vec<i32>,
    #[serde(default)]
    pub timeout_ms: Option<u64>,
    #[serde(default)]
    pub max_line_bytes: Option<usize>,
    pub source: TextSearchSource,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct SearchMatchEntry {
    pub line: u64,
    pub column: usize,
    pub match_length: usize,
    pub line_content: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub display_column: Option<usize>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub display_match_length: Option<usize>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct SearchFileResultEntry {
    pub file_path: String,
    pub relative_path: String,
    pub matches: Vec<SearchMatchEntry>,
    pub match_count: usize,
}

#[derive(Debug, Serialize, PartialEq, Eq)]
#[serde(tag = "status", rename_all = "snake_case")]
pub enum WorkspaceTextSearchResponse {
    Ok {
        files: Vec<SearchFileResultEntry>,
        #[serde(rename = "totalMatches")]
        total_matches: usize,
        truncated: bool,
    },
    Error {
        kind: TextSearchFailureKind,
        message: String,
        #[serde(skip_serializing_if = "Option::is_none")]
        code: Option<String>,
        #[serde(skip_serializing_if = "Option::is_none", rename = "exitCode")]
        exit_code: Option<i32>,
    },
}

#[derive(Debug, Clone, Copy, Serialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum TextSearchFailureKind {
    InvalidRequest,
    MissingCwd,
    Unavailable,
    TransientSpawn,
    SpawnFailed,
    Cancelled,
    SearchFailed,
}

impl WorkspaceTextSearchResponse {
    fn failure(kind: TextSearchFailureKind, message: impl Into<String>) -> Self {
        Self::Error {
            kind,
            message: message.into(),
            code: None,
            exit_code: None,
        }
    }

    fn failure_with_code(
        kind: TextSearchFailureKind,
        message: impl Into<String>,
        code: impl Into<String>,
    ) -> Self {
        Self::Error {
            kind,
            message: message.into(),
            code: Some(code.into()),
            exit_code: None,
        }
    }
}

#[derive(Debug, Deserialize)]
struct RgJsonMessage<'a> {
    #[serde(rename = "type")]
    msg_type: Option<String>,
    #[serde(borrow)]
    data: Option<RgJsonData<'a>>,
}

#[derive(Debug, Deserialize)]
struct RgJsonData<'a> {
    path: Option<RgJsonTextOrBytes>,
    lines: Option<RgJsonTextOrBytes>,
    line_number: Option<u64>,
    #[serde(default, borrow, deserialize_with = "present_submatches")]
    submatches: Option<&'a RawValue>,
}

#[derive(Debug, Deserialize)]
struct RgJsonTextOrBytes {
    text: Option<String>,
    bytes: Option<String>,
}

#[derive(Debug, Deserialize)]
struct RgJsonSubmatch {
    start: Option<usize>,
    end: Option<usize>,
}

// Missing means no ranges. A present null must still fail sequence validation.
fn present_submatches<'de, D: Deserializer<'de>>(
    input: D,
) -> Result<Option<&'de RawValue>, D::Error> {
    <&RawValue>::deserialize(input).map(Some)
}

#[derive(Default)]
struct ValidatedRanges {
    hits: Vec<(usize, usize)>,
    skipped: bool,
}

struct RangeReader<'a> {
    offsets: Utf8OffsetReader<'a>,
    remaining: usize,
}

impl<'de> Visitor<'de> for RangeReader<'_> {
    type Value = ValidatedRanges;

    fn expecting(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str("an array of ripgrep submatches")
    }

    fn visit_seq<S: SeqAccess<'de>>(mut self, mut seq: S) -> Result<Self::Value, S::Error> {
        let mut ranges = ValidatedRanges::default();
        // Decode the entire typed sequence before publishing any hit from this record.
        while let Some(sub) = seq.next_element::<RgJsonSubmatch>()? {
            if ranges.hits.len() >= self.remaining {
                continue;
            }
            let (Some(start), Some(end)) = (sub.start, sub.end) else {
                ranges.skipped = true;
                continue;
            };
            let start = self.offsets.read_offset(start);
            let end = self.offsets.read_offset(end);
            if let (Some(start), Some(end)) = (start, end) {
                ranges.hits.push((start, end.saturating_sub(start)));
            } else {
                ranges.skipped = true;
            }
        }
        Ok(ranges)
    }
}

// Borrow the array until the line is available, even if submatches precedes lines.
fn read_ranges(
    raw: Option<&RawValue>,
    offsets: Utf8OffsetReader<'_>,
    remaining: usize,
) -> serde_json::Result<ValidatedRanges> {
    let Some(raw) = raw else {
        return Ok(ValidatedRanges::default());
    };
    let mut input = serde_json::Deserializer::from_str(raw.get());
    let ranges = input.deserialize_seq(RangeReader { offsets, remaining })?;
    input.end()?;
    Ok(ranges)
}

struct SearchAccumulator {
    files: Vec<SearchFileResultEntry>,
    file_index: HashMap<String, usize>,
    total_matches: usize,
    truncated: bool,
}

impl SearchAccumulator {
    fn new() -> Self {
        Self {
            files: Vec::new(),
            file_index: HashMap::new(),
            total_matches: 0,
            truncated: false,
        }
    }

    #[allow(clippy::too_many_arguments)]
    fn push_match(
        &mut self,
        abs_path: &str,
        rel_path: &str,
        line_content: &str,
        match_start: usize,
        match_length: usize,
        line_number: u64,
        max_results: usize,
    ) -> bool {
        let clamped = clamp_line_context(line_content, match_start, match_length);
        let idx = match self.file_index.get(abs_path) {
            Some(&i) => i,
            None => {
                let i = self.files.len();
                self.file_index.insert(abs_path.to_owned(), i);
                self.files.push(SearchFileResultEntry {
                    file_path: abs_path.to_owned(),
                    relative_path: rel_path.to_owned(),
                    matches: Vec::new(),
                    match_count: 0,
                });
                i
            }
        };
        let entry = &mut self.files[idx];
        entry.matches.push(SearchMatchEntry {
            line: line_number,
            column: clamped.column,
            match_length: clamped.match_length,
            line_content: clamped.line_content,
            display_column: clamped.display_column,
            display_match_length: clamped.display_match_length,
        });
        entry.match_count += 1;
        self.total_matches += 1;
        if self.total_matches >= max_results {
            self.truncated = true;
            return true;
        }
        false
    }

    fn finalize(self) -> WorkspaceTextSearchResponse {
        let files = self
            .files
            .into_iter()
            .filter(|f| !f.matches.is_empty())
            .collect();
        WorkspaceTextSearchResponse::Ok {
            files,
            total_matches: self.total_matches,
            truncated: self.truncated,
        }
    }
}

struct ClampedLineContext {
    line_content: String,
    column: usize,
    match_length: usize,
    display_column: Option<usize>,
    display_match_length: Option<usize>,
}

fn clamp_line_context(text: &str, match_start: usize, match_length: usize) -> ClampedLineContext {
    let utf16_len = if text.is_ascii() {
        text.len()
    } else {
        text.encode_utf16().count()
    };
    if utf16_len <= MAX_LINE_CONTENT_LENGTH {
        return ClampedLineContext {
            line_content: text.to_owned(),
            column: match_start + 1,
            match_length,
            display_column: None,
            display_match_length: None,
        };
    }

    let clamped_match_len = match_length.min(MAX_LINE_CONTENT_LENGTH);
    let remaining = MAX_LINE_CONTENT_LENGTH - clamped_match_len;
    let left_budget = remaining / 2;
    let mut window_start = match_start.saturating_sub(left_budget);
    let mut window_end = (window_start + MAX_LINE_CONTENT_LENGTH).min(utf16_len);
    window_start = window_end.saturating_sub(MAX_LINE_CONTENT_LENGTH);

    // Map UTF-16 code unit bounds to valid UTF-8 char boundaries without splitting surrogate pairs.
    let (byte_start, adjusted_start, byte_end, adjusted_end) = if text.is_ascii() {
        (window_start, window_start, window_end, window_end)
    } else {
        let mut cu = 0_usize;
        let mut b_start = 0_usize;
        let mut adj_start = window_start;
        let mut start_set = window_start == 0;
        let mut b_end = text.len();
        let mut adj_end = utf16_len;
        let mut end_set = false;
        for (byte_idx, ch) in text.char_indices() {
            let ch_cu = ch.len_utf16();
            let next_cu = cu + ch_cu;
            if !start_set {
                if cu == window_start {
                    b_start = byte_idx;
                    adj_start = cu;
                    start_set = true;
                } else if cu < window_start && window_start < next_cu {
                    // window_start landed on low surrogate: advance past this astral char.
                    b_start = byte_idx + ch.len_utf8();
                    adj_start = next_cu;
                    start_set = true;
                }
            }
            if !end_set {
                if next_cu == window_end {
                    b_end = byte_idx + ch.len_utf8();
                    adj_end = next_cu;
                    end_set = true;
                } else if cu < window_end && window_end < next_cu {
                    // window_end landed on high surrogate: stop before this astral char (sliceAtCodeUnitLimit).
                    b_end = byte_idx;
                    adj_end = cu;
                    end_set = true;
                }
            }
            cu = next_cu;
        }
        if !start_set {
            b_start = text.len();
            adj_start = cu;
        }
        if b_end < b_start {
            b_end = b_start;
            adj_end = adj_start;
        }
        (b_start, adj_start, b_end, adj_end)
    };

    window_start = adjusted_start;
    window_end = adjusted_end;
    let slice = &text[byte_start..byte_end];
    let display_start = match_start.min(window_end).max(window_start);
    let display_match_length = (match_start + match_length)
        .min(window_end)
        .saturating_sub(display_start);
    let mut column = display_start - window_start + 1;
    let mut snippet = String::with_capacity(slice.len() + 6);
    if window_start > 0 {
        snippet.push('\u{2026}');
        column += 1;
    }
    snippet.push_str(slice);
    if window_end < utf16_len {
        snippet.push('\u{2026}');
    }
    ClampedLineContext {
        line_content: snippet,
        column: match_start + 1,
        match_length,
        display_column: Some(column),
        display_match_length: Some(display_match_length),
    }
}

struct Utf8OffsetReader<'a> {
    bytes: &'a [u8],
    byte_pos: usize,
    utf16_col: usize,
    is_valid_utf8: bool,
}

impl<'a> Utf8OffsetReader<'a> {
    fn from_str(text: &'a str) -> Self {
        Self {
            bytes: text.as_bytes(),
            byte_pos: 0,
            utf16_col: 0,
            is_valid_utf8: true,
        }
    }

    fn from_raw_bytes(bytes: &'a [u8]) -> Self {
        Self {
            bytes,
            byte_pos: 0,
            utf16_col: 0,
            is_valid_utf8: false,
        }
    }

    fn read_offset(&mut self, target_byte: usize) -> Option<usize> {
        if target_byte < self.byte_pos {
            return None;
        }
        if self.is_valid_utf8 {
            while self.byte_pos < target_byte && self.byte_pos < self.bytes.len() {
                let lead = self.bytes[self.byte_pos];
                let width = if lead < 0x80 {
                    1
                } else if lead < 0xe0 {
                    2
                } else if lead < 0xf0 {
                    3
                } else {
                    4
                };
                self.byte_pos += width;
                self.utf16_col += if width == 4 { 2 } else { 1 };
            }
        } else {
            while self.byte_pos < target_byte && self.byte_pos < self.bytes.len() {
                let width = utf8_sequence_width(self.bytes, self.byte_pos);
                self.byte_pos += width;
                self.utf16_col += if width == 4 { 2 } else { 1 };
            }
        }
        if self.byte_pos == target_byte {
            Some(self.utf16_col)
        } else {
            None
        }
    }
}

fn utf8_sequence_width(bytes: &[u8], start: usize) -> usize {
    let lead = bytes[start];
    let expected = if (0xc2..=0xdf).contains(&lead) {
        2
    } else if (0xe0..=0xef).contains(&lead) {
        3
    } else if (0xf0..=0xf4).contains(&lead) {
        4
    } else {
        1
    };
    for offset in 1..expected {
        let Some(&next) = bytes.get(start + offset) else {
            return offset;
        };
        if !(0x80..=0xbf).contains(&next)
            || (offset == 1
                && ((lead == 0xe0 && next < 0xa0)
                    || (lead == 0xed && next >= 0xa0)
                    || (lead == 0xf0 && next < 0x90)
                    || (lead == 0xf4 && next >= 0x90)))
        {
            return offset;
        }
    }
    expected
}

fn decode_base64(input: &str) -> Vec<u8> {
    let mut out = Vec::with_capacity((input.len() / 4) * 3);
    let mut buf = 0_u32;
    let mut bits = 0_u8;
    for b in input.bytes() {
        let val = match b {
            b'A'..=b'Z' => b - b'A',
            b'a'..=b'z' => b - b'a' + 26,
            b'0'..=b'9' => b - b'0' + 52,
            b'+' | b'-' => 62,
            b'/' | b'_' => 63,
            b'=' => break,
            _ => continue,
        };
        buf = (buf << 6) | u32::from(val);
        bits += 6;
        if bits >= 8 {
            bits -= 8;
            out.push(((buf >> bits) & 0xff) as u8);
        }
    }
    out
}

fn ingest_rg_json_line(
    line: &str,
    result_root_path: &str,
    wsl_distro_for_output: Option<&str>,
    acc: &mut SearchAccumulator,
    max_results: usize,
) -> bool {
    if acc.total_matches >= max_results {
        return true;
    }
    if line.is_empty() {
        return false;
    }
    let msg: RgJsonMessage<'_> = match serde_json::from_str(line) {
        Ok(msg) => msg,
        Err(_) => {
            acc.truncated = true;
            return false;
        }
    };
    let Some(data) = msg.data else {
        return false;
    };
    let is_match = msg.msg_type.as_deref() == Some("match");
    let path = data.path.and_then(|p| p.text);
    let Some(raw_path) = path.filter(|p| {
        is_match && (wsl_distro_for_output.is_none() || !p.contains('\\'))
    }) else {
        let malformed = read_ranges(data.submatches, Utf8OffsetReader::from_str(""), 0).is_err();
        acc.truncated |= is_match || malformed;
        return false;
    };
    let mapped_path = if let Some(distro) = wsl_distro_for_output {
        if raw_path.starts_with('/') {
            to_windows_wsl_path(&raw_path, distro)
        } else {
            raw_path
        }
    } else {
        raw_path
    };

    let abs_path = resolve_search_result_path(result_root_path, &mapped_path);
    let rel_path = normalize_relative_path(
        &relative_to_search_root(result_root_path, &abs_path),
        Some(result_root_path),
    );
    let line_number = data.line_number.unwrap_or(0);

    let owned_raw_bytes: Vec<u8>;
    let line_content_owned: String;
    let (line_content, reader) = match data.lines {
        Some(RgJsonTextOrBytes {
            text: Some(text), ..
        }) => {
            line_content_owned = text;
            let trimmed = line_content_owned
                .strip_suffix('\n')
                .unwrap_or(&line_content_owned);
            (trimmed, Utf8OffsetReader::from_str(&line_content_owned))
        }
        Some(RgJsonTextOrBytes {
            bytes: Some(b64), ..
        }) => {
            owned_raw_bytes = decode_base64(&b64);
            let decoded = String::from_utf8_lossy(&owned_raw_bytes).into_owned();
            line_content_owned = decoded;
            let trimmed = line_content_owned
                .strip_suffix('\n')
                .unwrap_or(&line_content_owned);
            (trimmed, Utf8OffsetReader::from_raw_bytes(&owned_raw_bytes))
        }
        _ => {
            line_content_owned = String::new();
            (
                line_content_owned.as_str(),
                Utf8OffsetReader::from_str(&line_content_owned),
            )
        }
    };

    let remaining = max_results - acc.total_matches;
    let Ok(ranges) = read_ranges(data.submatches, reader, remaining) else {
        acc.truncated = true;
        return false;
    };
    acc.truncated |= ranges.skipped;
    if ranges.hits.is_empty() && !ranges.skipped {
        let first_len = line_content.chars().next().map_or(0, |ch| ch.len_utf16());
        return acc.push_match(
            &abs_path,
            &rel_path,
            line_content,
            0,
            first_len,
            line_number,
            max_results,
        );
    }

    for (start, length) in ranges.hits {
        if acc.push_match(
            &abs_path,
            &rel_path,
            line_content,
            start,
            length,
            line_number,
            max_results,
        ) {
            return true;
        }
    }
    false
}

struct SearchDiagnostics {
    skippable_os_errors: HashSet<i32>,
    bytes: Vec<u8>,
    partial_line: String,
    skipped_path_count: usize,
    saw_other_error: bool,
}

impl SearchDiagnostics {
    fn new(skippable: &[i32]) -> Self {
        Self {
            skippable_os_errors: skippable.iter().copied().collect(),
            bytes: Vec::with_capacity(MAX_SEARCH_ERROR_BYTES.min(512)),
            partial_line: String::new(),
            skipped_path_count: 0,
            saw_other_error: false,
        }
    }

    fn append(&mut self, chunk: &[u8]) {
        if !self.skippable_os_errors.is_empty() && !self.saw_other_error {
            let text = String::from_utf8_lossy(chunk);
            self.classify(&text);
        }
        if self.bytes.len() < MAX_SEARCH_ERROR_BYTES {
            let remaining = MAX_SEARCH_ERROR_BYTES - self.bytes.len();
            let take = remaining.min(chunk.len());
            self.bytes.extend_from_slice(&chunk[..take]);
        }
    }

    fn classify(&mut self, text: &str) {
        let combined = if self.partial_line.is_empty() {
            text.to_owned()
        } else {
            let mut s = std::mem::take(&mut self.partial_line);
            s.push_str(text);
            s
        };
        let mut iter = combined.split('\n').peekable();
        while let Some(part) = iter.next() {
            if iter.peek().is_none() {
                self.partial_line = part.to_owned();
                if self.partial_line.encode_utf16().count() > MAX_STDERR_LINE_CHARS {
                    self.saw_other_error = true;
                }
            } else {
                self.classify_line(part);
            }
        }
    }

    fn classify_line(&mut self, line: &str) {
        let trimmed = line.trim_end_matches('\r');
        if trimmed.trim().is_empty() {
            return;
        }
        if let Some(code) = parse_per_path_os_error(trimmed)
            && self.skippable_os_errors.contains(&code)
        {
            self.skipped_path_count += 1;
            return;
        }
        self.saw_other_error = true;
    }

    fn only_skipped_paths(&mut self) -> bool {
        if self.skippable_os_errors.is_empty() || self.saw_other_error {
            return false;
        }
        let tail = std::mem::take(&mut self.partial_line);
        self.classify_line(&tail);
        !self.saw_other_error && self.skipped_path_count > 0
    }

    fn detail(&self) -> String {
        String::from_utf8_lossy(&self.bytes).trim().to_owned()
    }
}

/// Match `^rg: .+: .+ \(os error (\d+)\)$`
fn parse_per_path_os_error(line: &str) -> Option<i32> {
    let rest = line.strip_prefix("rg: ")?;
    let colon_pos = rest.find(": ")?;
    if colon_pos == 0 {
        return None;
    }
    let after_colon = &rest[colon_pos + 2..];
    let stripped = after_colon.strip_suffix(')')?;
    let marker = " (os error ";
    let marker_pos = stripped.rfind(marker)?;
    if marker_pos == 0 {
        return None;
    }
    let digits = &stripped[marker_pos + marker.len()..];
    if digits.is_empty() || !digits.bytes().all(|b| b.is_ascii_digit()) {
        return None;
    }
    digits.parse::<i32>().ok()
}

pub fn serve_workspace_search_text<R, W>(mut reader: R, mut writer: W) -> io::Result<()>
where
    R: BufRead + Send + 'static,
    W: Write,
{
    let response = match read_request_line(&mut reader) {
        Ok(request) => execute_workspace_search_text(request, reader),
        Err(response) => response,
    };
    serde_json::to_writer(&mut writer, &response)?;
    writer.write_all(b"\n")?;
    writer.flush()
}

fn read_request_line<R: BufRead>(
    reader: &mut R,
) -> Result<WorkspaceTextSearchRequest, WorkspaceTextSearchResponse> {
    let mut line = Vec::new();
    let mut total = 0_usize;
    loop {
        let available = reader.fill_buf().map_err(|error| {
            WorkspaceTextSearchResponse::failure(
                TextSearchFailureKind::InvalidRequest,
                format!("failed reading workspace text-search request: {error}"),
            )
        })?;
        if available.is_empty() {
            break;
        }
        if let Some(pos) = memchr::memchr(b'\n', available) {
            total += pos;
            if total > MAX_REQUEST_LINE_BYTES {
                return Err(WorkspaceTextSearchResponse::failure(
                    TextSearchFailureKind::InvalidRequest,
                    "workspace text-search request header exceeded 1 MiB limit",
                ));
            }
            line.extend_from_slice(&available[..pos]);
            reader.consume(pos + 1);
            break;
        }
        total += available.len();
        if total > MAX_REQUEST_LINE_BYTES {
            return Err(WorkspaceTextSearchResponse::failure(
                TextSearchFailureKind::InvalidRequest,
                "workspace text-search request header exceeded 1 MiB limit",
            ));
        }
        line.extend_from_slice(available);
        let len = available.len();
        reader.consume(len);
    }

    if line.is_empty() {
        return Err(WorkspaceTextSearchResponse::failure(
            TextSearchFailureKind::InvalidRequest,
            "missing workspace text-search JSON request header",
        ));
    }
    serde_json::from_slice(&line).map_err(|error| {
        WorkspaceTextSearchResponse::failure(
            TextSearchFailureKind::InvalidRequest,
            format!("invalid workspace text-search request JSON: {error}"),
        )
    })
}

pub fn execute_workspace_search_text<R: BufRead + Send + 'static>(
    request: WorkspaceTextSearchRequest,
    stdin_reader: R,
) -> WorkspaceTextSearchResponse {
    if request.root_path.is_empty() || request.root_path.as_bytes().contains(&0) {
        return WorkspaceTextSearchResponse::failure(
            TextSearchFailureKind::InvalidRequest,
            "rootPath must be non-empty without NUL bytes",
        );
    }
    if request.result_root_path.is_empty() || request.result_root_path.as_bytes().contains(&0) {
        return WorkspaceTextSearchResponse::failure(
            TextSearchFailureKind::InvalidRequest,
            "resultRootPath must be non-empty without NUL bytes",
        );
    }
    let max_results = request
        .max_results
        .unwrap_or(DEFAULT_SEARCH_MAX_RESULTS)
        .clamp(1, DEFAULT_SEARCH_MAX_RESULTS);
    let max_line_bytes = request
        .max_line_bytes
        .unwrap_or(SEARCH_SUBPROCESS_MAX_LINE_BYTES)
        .min(SEARCH_SUBPROCESS_MAX_LINE_BYTES);

    match &request.source {
        TextSearchSource::Stdin | TextSearchSource::StdinFramed => {
            let mut acc = SearchAccumulator::new();
            if let Err(error) = consume_ndjson_stream(
                stdin_reader,
                &request.result_root_path,
                request.wsl_distro_for_output.as_deref(),
                &mut acc,
                max_results,
                max_line_bytes,
                matches!(&request.source, TextSearchSource::Stdin),
            ) {
                return output_read_failure(error);
            }
            acc.finalize()
        }
        TextSearchSource::Rg {
            program,
            args,
            wait_for_cancel_on_stdin,
        } => {
            if program.is_empty() || program.as_bytes().contains(&0) {
                return WorkspaceTextSearchResponse::failure(
                    TextSearchFailureKind::InvalidRequest,
                    "rg program path must be non-empty without NUL bytes",
                );
            }
            if !is_cwd_usable(&request.root_path) {
                return WorkspaceTextSearchResponse::failure(
                    TextSearchFailureKind::MissingCwd,
                    format!("Search root is not reachable: {}", request.root_path),
                );
            }
            run_rg_text_search(
                program,
                args,
                *wait_for_cancel_on_stdin,
                stdin_reader,
                &request,
                max_results,
                max_line_bytes,
            )
        }
    }
}

fn output_read_failure(error: io::Error) -> WorkspaceTextSearchResponse {
    WorkspaceTextSearchResponse::failure(
        TextSearchFailureKind::SearchFailed,
        format!("failed reading ripgrep search output: {error}"),
    )
}

/// Only a clean EOF can promote an unterminated tail to a complete record.
/// The boolean marks an intentional early stop at the match cap.
fn consume_ndjson_stream<R: Read>(
    mut reader: R,
    result_root_path: &str,
    wsl_distro_for_output: Option<&str>,
    acc: &mut SearchAccumulator,
    max_results: usize,
    max_line_bytes: usize,
    process_tail: bool,
) -> io::Result<(bool, Option<Vec<u8>>)> {
    let mut chunk = vec![0_u8; STREAM_READ_CHUNK_BYTES];
    let mut pending: Vec<u8> = Vec::with_capacity(4096);
    let mut discarding = false;

    loop {
        let n = match reader.read(&mut chunk) {
            Ok(0) => break,
            Ok(n) => n,
            Err(error) if error.kind() == io::ErrorKind::Interrupted => continue,
            Err(error) => return Err(error),
        };
        let slice = &chunk[..n];
        let mut cursor = 0;
        while cursor < slice.len() {
            let nl = memchr::memchr(b'\n', &slice[cursor..]).map(|p| cursor + p);
            let end = nl.unwrap_or(slice.len());
            let seg_len = end - cursor;

            if discarding {
                if let Some(pos) = nl {
                    discarding = false;
                    cursor = pos + 1;
                    continue;
                } else {
                    break;
                }
            }

            if pending.len() + seg_len > max_line_bytes {
                pending.clear();
                acc.truncated = true;
                if let Some(pos) = nl {
                    cursor = pos + 1;
                    continue;
                } else {
                    discarding = true;
                    break;
                }
            }

            if let Some(pos) = nl {
                let stop = if pending.is_empty() {
                    let line = String::from_utf8_lossy(&slice[cursor..pos]);
                    ingest_rg_json_line(
                        &line,
                        result_root_path,
                        wsl_distro_for_output,
                        acc,
                        max_results,
                    )
                } else {
                    pending.extend_from_slice(&slice[cursor..pos]);
                    let line = String::from_utf8_lossy(&pending);
                    let res = ingest_rg_json_line(
                        &line,
                        result_root_path,
                        wsl_distro_for_output,
                        acc,
                        max_results,
                    );
                    pending.clear();
                    res
                };
                if stop {
                    return Ok((true, None));
                }
                cursor = pos + 1;
            } else {
                pending.extend_from_slice(&slice[cursor..end]);
                break;
            }
        }
    }

    if discarding {
        pending.clear();
    }
    if process_tail && !pending.is_empty() {
        let line = String::from_utf8_lossy(&pending);
        ingest_rg_json_line(
            &line,
            result_root_path,
            wsl_distro_for_output,
            acc,
            max_results,
        );
        return Ok((false, None));
    }
    let tail = if pending.is_empty() {
        None
    } else {
        Some(pending)
    };
    Ok((false, tail))
}

fn is_cwd_usable(root_path: &str) -> bool {
    fs::metadata(Path::new(root_path)).is_ok_and(|meta| meta.is_dir())
}

fn transient_errno_code(error: &io::Error) -> Option<&'static str> {
    match error.raw_os_error() {
        #[cfg(unix)]
        Some(11 | 35) => Some("EAGAIN"),
        #[cfg(unix)]
        Some(12) => Some("ENOMEM"),
        #[cfg(unix)]
        Some(23) => Some("ENFILE"),
        #[cfg(unix)]
        Some(24) => Some("EMFILE"),
        _ => None,
    }
}

fn classify_spawn_error(error: &io::Error, root_path: &str) -> WorkspaceTextSearchResponse {
    if let Some(code) = transient_errno_code(error) {
        return WorkspaceTextSearchResponse::failure_with_code(
            TextSearchFailureKind::TransientSpawn,
            format!("rg could not start ({code}); try again"),
            code,
        );
    }
    if error.kind() == io::ErrorKind::NotFound {
        if is_cwd_usable(root_path) {
            return WorkspaceTextSearchResponse::failure(
                TextSearchFailureKind::Unavailable,
                "Bundled ripgrep binary is unavailable",
            );
        }
        return WorkspaceTextSearchResponse::failure(
            TextSearchFailureKind::MissingCwd,
            format!("Search root is not reachable: {root_path}"),
        );
    }
    WorkspaceTextSearchResponse::failure(
        TextSearchFailureKind::SpawnFailed,
        format!("rg failed to start: {error}"),
    )
}

fn run_rg_text_search<R: BufRead + Send + 'static>(
    program: &str,
    args: &[String],
    wait_for_cancel_on_stdin: bool,
    mut stdin_reader: R,
    request: &WorkspaceTextSearchRequest,
    max_results: usize,
    max_line_bytes: usize,
) -> WorkspaceTextSearchResponse {
    let timeout_ms = request.timeout_ms.unwrap_or(DEFAULT_TIMEOUT_MS);
    let mut child = match Command::new(program)
        .args(args)
        .current_dir(&request.root_path)
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
    {
        Ok(child) => child,
        Err(error) => return classify_spawn_error(&error, &request.root_path),
    };

    let stdout = match child.stdout.take() {
        Some(stdout) => stdout,
        None => {
            let _ = child.kill();
            let _ = child.wait();
            return WorkspaceTextSearchResponse::failure(
                TextSearchFailureKind::SpawnFailed,
                "rg stdout pipe unavailable",
            );
        }
    };
    let stderr = child.stderr.take();
    let skippable = request.skippable_path_os_errors.clone();
    let stderr_handle = thread::spawn(move || {
        let mut diag = SearchDiagnostics::new(&skippable);
        if let Some(mut reader) = stderr {
            let mut chunk = [0_u8; 4096];
            loop {
                match reader.read(&mut chunk) {
                    Ok(0) | Err(_) => break,
                    Ok(n) => diag.append(&chunk[..n]),
                }
            }
        }
        diag
    });

    let shared_child: Arc<Mutex<Child>> = Arc::new(Mutex::new(child));
    let done = Arc::new(AtomicBool::new(false));
    let stop_reason = Arc::new(AtomicU8::new(STOP_NONE));
    let (done_tx, done_rx) = mpsc::channel::<()>();

    let timeout_child = Arc::clone(&shared_child);
    let timeout_done = Arc::clone(&done);
    let timeout_reason = Arc::clone(&stop_reason);
    let timeout_handle = thread::spawn(move || {
        if timeout_ms == 0 {
            return;
        }
        if done_rx
            .recv_timeout(Duration::from_millis(timeout_ms))
            .is_err()
            && !timeout_done.load(Ordering::Acquire)
        {
            let _ = timeout_reason.compare_exchange(
                STOP_NONE,
                STOP_TIMED_OUT,
                Ordering::AcqRel,
                Ordering::Acquire,
            );
            if let Ok(mut guard) = timeout_child.lock() {
                let _ = guard.kill();
            }
        }
    });

    if wait_for_cancel_on_stdin {
        let cancel_child = Arc::clone(&shared_child);
        let cancel_done = Arc::clone(&done);
        let cancel_reason = Arc::clone(&stop_reason);
        thread::spawn(move || {
            let mut byte = [0_u8; 1];
            let _ = stdin_reader.read(&mut byte);
            if !cancel_done.load(Ordering::Acquire) {
                let _ = cancel_reason.compare_exchange(
                    STOP_NONE,
                    STOP_CANCELLED,
                    Ordering::AcqRel,
                    Ordering::Acquire,
                );
                if let Ok(mut guard) = cancel_child.lock() {
                    let _ = guard.kill();
                }
            }
        });
    }

    let mut acc = SearchAccumulator::new();
    let stream = consume_ndjson_stream(
        stdout,
        &request.result_root_path,
        request.wsl_distro_for_output.as_deref(),
        &mut acc,
        max_results,
        max_line_bytes,
        false,
    );

    // A failed pipe, like a capped search, must retire the child before reporting its result.
    if !matches!(&stream, Ok((false, _))) && let Ok(mut guard) = shared_child.lock() {
        let _ = guard.kill();
    }

    let exit_status = crate::wait_for_rg(|| {
        shared_child
            .lock()
            .map_err(|_| io::Error::other("rg lock poisoned"))?
            .try_wait()
    });
    done.store(true, Ordering::Release);
    let _ = done_tx.send(());
    let _ = timeout_handle.join();

    let mut diagnostics = stderr_handle
        .join()
        .unwrap_or_else(|_| SearchDiagnostics::new(&[]));

    let reason = stop_reason.load(Ordering::Acquire);
    if reason == STOP_CANCELLED {
        return WorkspaceTextSearchResponse::failure(
            TextSearchFailureKind::Cancelled,
            "Search was cancelled",
        );
    }
    if reason == STOP_TIMED_OUT {
        acc.truncated = true;
        return acc.finalize();
    }
    let (stopped_early, tail) = match stream {
        Ok(result) => result,
        Err(error) => return output_read_failure(error),
    };
    if stopped_early {
        acc.truncated = true;
        return acc.finalize();
    }

    let (code, signal_label): (Option<i32>, Option<String>) = match exit_status {
        Some(status) => {
            #[cfg(unix)]
            {
                use std::os::unix::process::ExitStatusExt;
                let sig = status.signal().map(|s| format!("SIG{s}"));
                (status.code(), sig)
            }
            #[cfg(not(unix))]
            {
                (status.code(), None)
            }
        }
        None => (None, None),
    };

    if code == Some(RIPGREP_MISSING_CWD_EXIT_CODE) {
        return WorkspaceTextSearchResponse::failure(
            TextSearchFailureKind::MissingCwd,
            format!("Search root is not reachable: {}", request.root_path),
        );
    }

    if signal_label.is_none()
        && matches!(code, Some(0) | Some(1))
        && let Some(tail_bytes) = tail
    {
        let line = String::from_utf8_lossy(&tail_bytes);
        ingest_rg_json_line(
            &line,
            &request.result_root_path,
            request.wsl_distro_for_output.as_deref(),
            &mut acc,
            max_results,
        );
    }

    if matches!(code, Some(0) | Some(1)) || (signal_label.is_some() && acc.truncated) {
        return acc.finalize();
    }
    if code == Some(2) && diagnostics.only_skipped_paths() {
        return acc.finalize();
    }
    if acc.total_matches > 0 {
        acc.truncated = true;
        return acc.finalize();
    }

    let detail = diagnostics.detail();
    let exit_desc = signal_label
        .or_else(|| code.map(|c| c.to_string()))
        .unwrap_or_else(|| "-1".to_owned());
    let message = if detail.is_empty() {
        format!("Search failed ({exit_desc})")
    } else {
        format!("Search failed ({exit_desc}): {detail}")
    };
    WorkspaceTextSearchResponse::Error {
        kind: TextSearchFailureKind::SearchFailed,
        message,
        code: None,
        exit_code: code,
    }
}

#[cfg(test)]
mod bounded_ranges {
    use super::{RgJsonMessage, Utf8OffsetReader, read_ranges};

    #[test]
    fn borrows_the_original_array_and_stages_only_the_remaining_hits() {
        let row = concat!(
            r#"{"data":{"submatches":[{"start":0,"end":1},{"start":2,"end":3},"#,
            r#"{"start":4,"end":5}],"lines":{"text":"a a a"}},"type":"match"}"#
        );
        let msg: RgJsonMessage<'_> = serde_json::from_str(row).unwrap();
        let raw = msg.data.unwrap().submatches.unwrap();
        let start = row.find('[').unwrap();
        assert_eq!(raw.get().as_ptr(), row[start..].as_ptr());
        for remaining in 0..=3 {
            let offsets = Utf8OffsetReader::from_str("a a a");
            let ranges = read_ranges(Some(raw), offsets, remaining).unwrap();
            assert_eq!(ranges.hits.as_slice(), &[(0, 1), (2, 1), (4, 1)][..remaining]);
            assert!(!ranges.skipped);
        }
    }
}
