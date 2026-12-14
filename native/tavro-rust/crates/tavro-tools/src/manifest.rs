use crate::containment::path_inside_plugin_root;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::{HashMap, HashSet, VecDeque};
use std::fs::{self, File};
use std::io::Read;
use std::path::{Path, PathBuf};
use thiserror::Error;

pub const PLUGIN_MANIFEST_FILENAME: &str = "tavro-plugin.json";
pub const LEGACY_PLUGIN_MANIFEST_FILENAME: &str = "orca-plugin.json";
pub const PLUGIN_MANIFEST_FILENAMES: [&str; 2] = [
    PLUGIN_MANIFEST_FILENAME,
    LEGACY_PLUGIN_MANIFEST_FILENAME,
];

/// Bound startup/preview metadata reads independently of artifact payload sizes (BUG-001).
pub const PLUGIN_MANIFEST_MAX_BYTES: u64 = 1024 * 1024;
pub const PLUGIN_MANIFEST_MAX_TOP_LEVEL_KEYS: usize = 128;

// Bounded host-call static scan budgets (BUG-001).
pub const MAX_SCANNED_FILES: usize = 64;
pub const MAX_FILE_BYTES: usize = 8 * 1024 * 1024;
pub const MAX_TOTAL_BYTES: usize = 32 * 1024 * 1024;
pub const MAX_READ_ATTEMPTS: usize = 512;
pub const MAX_REFERENCES_PER_FILE: usize = 256;
pub const MAX_QUEUED: usize = 512;

const IMPORT_SUFFIXES: [&str; 9] = [
    "",
    ".js",
    ".mjs",
    ".cjs",
    ".ts",
    ".tsx",
    ".mts",
    ".jsx",
    "/index.js",
];

#[derive(Debug, Error)]
pub enum ManifestError {
    #[error("{0}")]
    Invalid(String),
    #[error("{0}")]
    Io(#[from] std::io::Error),
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum PluginSurface {
    Worker,
    Panel,
    Editor,
}

impl PluginSurface {
    fn label(self) -> &'static str {
        match self {
            Self::Worker => "the worker",
            Self::Panel => "panels",
            Self::Editor => "custom editors",
        }
    }

    fn key(self) -> &'static str {
        match self {
            Self::Worker => "worker",
            Self::Panel => "panel",
            Self::Editor => "editor",
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HostCallScanEntry {
    pub file: String,
    pub surface: PluginSurface,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HostApiMethodSpec {
    #[serde(default)]
    pub proposed: bool,
    #[serde(default)]
    pub deprecated_since: Option<u32>,
    pub surfaces: Vec<PluginSurface>,
    #[serde(default)]
    pub release_by_surface: HashMap<String, Option<String>>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HostApiCatalog {
    pub major: u32,
    pub minor: u32,
    pub has_since: String,
    pub namespaces: Vec<String>,
    pub methods: HashMap<String, HostApiMethodSpec>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PluginHostCallFindings {
    pub errors: Vec<String>,
    pub warnings: Vec<String>,
}

/// JS-aligned whitespace predicate (BUG-006: Rust `char::is_whitespace` includes U+0085 NEL,
/// while JS `String.prototype.trim()` / `\s` does not).
pub fn is_js_whitespace(ch: char) -> bool {
    matches!(
        ch,
        '\u{0009}'..='\u{000D}'
            | '\u{0020}'
            | '\u{00A0}'
            | '\u{1680}'
            | '\u{2000}'..='\u{200A}'
            | '\u{2028}'
            | '\u{2029}'
            | '\u{202F}'
            | '\u{205F}'
            | '\u{3000}'
            | '\u{FEFF}'
    )
}

fn trim_js(s: &str) -> &str {
    s.trim_matches(is_js_whitespace)
}

/// Reads a regular file under `root_dir` enforcing `PLUGIN_MANIFEST_MAX_BYTES` without following
/// symlinks (mirrors `readNodeFileWithinLimit(..., { regularFileOnly: true })`).
pub fn read_plugin_manifest_bytes(root_dir: &Path, name: &str) -> Result<Vec<u8>, ManifestError> {
    if name.is_empty() || name.contains('/') || name.contains('\\') || name == "." || name == ".." {
        return Err(ManifestError::Invalid(format!(
            "invalid manifest filename: {name}"
        )));
    }
    let path = root_dir.join(name);
    let meta = fs::symlink_metadata(&path)?;
    if !meta.file_type().is_file() {
        return Err(ManifestError::Invalid(format!(
            "{name} is not a regular file"
        )));
    }
    if meta.len() > PLUGIN_MANIFEST_MAX_BYTES {
        return Err(ManifestError::Invalid(format!(
            "{name} exceeds {PLUGIN_MANIFEST_MAX_BYTES} bytes"
        )));
    }
    let file = File::open(&path)?;
    let mut buf = Vec::with_capacity(meta.len() as usize);
    file.take(PLUGIN_MANIFEST_MAX_BYTES + 1)
        .read_to_end(&mut buf)?;
    if buf.len() as u64 > PLUGIN_MANIFEST_MAX_BYTES {
        return Err(ManifestError::Invalid(format!(
            "{name} exceeds {PLUGIN_MANIFEST_MAX_BYTES} bytes"
        )));
    }
    Ok(buf)
}

/// Selects and reads `tavro-plugin.json` or legacy `orca-plugin.json` under `root_dir`.
/// Rejects symlinks, non-regular files, oversized files, and conflicting dual manifests.
pub fn read_plugin_manifest_text(root_dir: &Path) -> Result<(String, String), ManifestError> {
    let mut present: [Option<fs::Metadata>; 2] = [None, None];
    for (idx, name) in PLUGIN_MANIFEST_FILENAMES.iter().enumerate() {
        let path = root_dir.join(name);
        match fs::symlink_metadata(&path) {
            Ok(meta) => {
                if !meta.file_type().is_file() {
                    return Err(ManifestError::Invalid(format!(
                        "{name} is not a regular file"
                    )));
                }
                if meta.len() > PLUGIN_MANIFEST_MAX_BYTES {
                    return Err(ManifestError::Invalid(format!(
                        "{name} exceeds {PLUGIN_MANIFEST_MAX_BYTES} bytes"
                    )));
                }
                present[idx] = Some(meta);
            }
            Err(err) if err.kind() == std::io::ErrorKind::NotFound => {}
            Err(err) => return Err(ManifestError::Io(err)),
        }
    }

    match (present[0].is_some(), present[1].is_some()) {
        (true, true) => {
            let current_bytes = read_plugin_manifest_bytes(root_dir, PLUGIN_MANIFEST_FILENAME)?;
            let legacy_bytes =
                read_plugin_manifest_bytes(root_dir, LEGACY_PLUGIN_MANIFEST_FILENAME)?;
            if current_bytes != legacy_bytes {
                return Err(ManifestError::Invalid(format!(
                    "Both {PLUGIN_MANIFEST_FILENAME} and legacy {LEGACY_PLUGIN_MANIFEST_FILENAME} exist with different contents. Keep one plugin manifest."
                )));
            }
            Ok((
                PLUGIN_MANIFEST_FILENAME.to_string(),
                String::from_utf8_lossy(&current_bytes).into_owned(),
            ))
        }
        (true, false) => {
            let bytes = read_plugin_manifest_bytes(root_dir, PLUGIN_MANIFEST_FILENAME)?;
            Ok((
                PLUGIN_MANIFEST_FILENAME.to_string(),
                String::from_utf8_lossy(&bytes).into_owned(),
            ))
        }
        (false, true) => {
            let bytes = read_plugin_manifest_bytes(root_dir, LEGACY_PLUGIN_MANIFEST_FILENAME)?;
            Ok((
                LEGACY_PLUGIN_MANIFEST_FILENAME.to_string(),
                String::from_utf8_lossy(&bytes).into_owned(),
            ))
        }
        (false, false) => Err(ManifestError::Invalid(format!(
            "missing {PLUGIN_MANIFEST_FILENAME}"
        ))),
    }
}

/// Validates manifest JSON payload size, root object structure, key count ceiling,
/// and `engines.tavro` `>=x.y.z` syntax when present.
pub fn validate_manifest_json_boundaries(raw_json: &str) -> Result<Value, ManifestError> {
    if raw_json.len() as u64 > PLUGIN_MANIFEST_MAX_BYTES {
        return Err(ManifestError::Invalid(format!(
            "manifest exceeds {PLUGIN_MANIFEST_MAX_BYTES} bytes"
        )));
    }
    let value: Value = serde_json::from_str(raw_json)
        .map_err(|err| ManifestError::Invalid(format!("invalid manifest JSON: {err}")))?;
    let Some(obj) = value.as_object() else {
        return Err(ManifestError::Invalid(
            "manifest root must be a JSON object".to_string(),
        ));
    };
    if obj.len() > PLUGIN_MANIFEST_MAX_TOP_LEVEL_KEYS {
        return Err(ManifestError::Invalid(format!(
            "manifest exceeds {PLUGIN_MANIFEST_MAX_TOP_LEVEL_KEYS} top-level keys"
        )));
    }
    if let Some(engines) = obj.get("engines").and_then(Value::as_object)
        && let Some(range) = engines.get("tavro").and_then(Value::as_str)
        && !is_valid_tavro_engine_range(range)
    {
        return Err(ManifestError::Invalid(
            "engines.tavro must be a \">=x.y.z\" version range".to_string(),
        ));
    }
    Ok(value)
}

pub fn is_valid_tavro_engine_range(range: &str) -> bool {
    if range.len() > 64 {
        return false;
    }
    let Some(rest) = range.strip_prefix(">=") else {
        return false;
    };
    let mut parts = rest.split('.');
    let Some(a) = parts.next() else {
        return false;
    };
    let Some(b) = parts.next() else {
        return false;
    };
    let Some(c) = parts.next() else {
        return false;
    };
    if parts.next().is_some() {
        return false;
    }
    !a.is_empty()
        && !b.is_empty()
        && !c.is_empty()
        && a.bytes().all(|ch| ch.is_ascii_digit())
        && b.bytes().all(|ch| ch.is_ascii_digit())
        && c.bytes().all(|ch| ch.is_ascii_digit())
}

/// Semver `>=x.y.z` check aligned with `satisfiesTavroEngineRange` in TS.
pub fn satisfies_tavro_engine_range(host_version: &str, range: &str) -> bool {
    let minimum = range.strip_prefix(">=").unwrap_or(range);
    let parse = |value: &str| -> [u64; 3] {
        let core = value.split(['-', '+']).next().unwrap_or("");
        let mut out = [0u64; 3];
        for (idx, part) in core.split('.').take(3).enumerate() {
            out[idx] = parse_js_int_prefix(part);
        }
        out
    };
    let host = parse(host_version);
    let min = parse(minimum);
    for i in 0..3 {
        if host[i] != min[i] {
            return host[i] > min[i];
        }
    }
    let before_plus = host_version.split('+').next().unwrap_or("");
    !before_plus.contains('-')
}

fn parse_js_int_prefix(part: &str) -> u64 {
    let trimmed = trim_js(part);
    let digits: String = trimmed
        .chars()
        .take_while(|c| c.is_ascii_digit())
        .collect();
    if digits.is_empty() {
        0
    } else {
        digits.parse::<u64>().unwrap_or(0)
    }
}

fn is_regex_preceder(b: u8) -> bool {
    matches!(
        b,
        b'(' | b','
            | b'='
            | b':'
            | b'['
            | b'!'
            | b'&'
            | b'|'
            | b'?'
            | b'{'
            | b'}'
            | b';'
            | b'+'
            | b'-'
            | b'*'
            | b'%'
            | b'<'
            | b'>'
            | b'~'
            | b'^'
    )
}

fn skip_regex_literal(bytes: &[u8], start: usize) -> usize {
    let mut in_class = false;
    let mut i = start + 1;
    while i < bytes.len() {
        match bytes[i] {
            b'\\' => {
                i += 2;
                continue;
            }
            b'\n' => return i,
            b'[' => in_class = true,
            b']' => in_class = false,
            b'/' if !in_class => return i + 1,
            _ => {}
        }
        i += 1;
    }
    bytes.len()
}

fn skip_string(bytes: &[u8], start: usize) -> usize {
    let quote = bytes[start];
    let mut i = start + 1;
    while i < bytes.len() {
        match bytes[i] {
            b'\\' => {
                i += 2;
                continue;
            }
            ch if ch == quote => return i + 1,
            b'\n' if quote != b'`' => return i,
            _ => {}
        }
        i += 1;
    }
    bytes.len()
}

fn strip_html_comments(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    let mut from = 0usize;
    while let Some(rel_open) = text[from..].find("<!--") {
        let open = from + rel_open;
        out.push_str(&text[from..open]);
        out.push(' ');
        let Some(rel_close) = text[open + 4..].find("-->") else {
            return out;
        };
        from = open + 4 + rel_close + 3;
    }
    out.push_str(&text[from..]);
    out
}

/// Blanks `//`, `/* */`, and (for HTML) `<!-- -->` comments while preserving strings and regex literals.
pub fn strip_script_comments(text: &str, html: bool) -> String {
    let owned;
    let source: &str = if html {
        owned = strip_html_comments(text);
        &owned
    } else {
        text
    };
    let bytes = source.as_bytes();
    let mut out = String::with_capacity(source.len());
    let mut from = 0usize;
    let mut last: Option<u8> = None;
    let mut i = 0usize;
    while i < bytes.len() {
        let ch = bytes[i];
        let next = bytes.get(i + 1).copied();
        if ch == b'/' && matches!(next, Some(b'/') | Some(b'*')) {
            out.push_str(&source[from..i]);
            out.push(' ');
            if next == Some(b'/') {
                i = match source[i..].find('\n') {
                    Some(rel) => i + rel,
                    None => bytes.len(),
                };
            } else {
                i = match source[i + 2..].find("*/") {
                    Some(rel) => i + 2 + rel + 2,
                    None => bytes.len(),
                };
            }
            from = i;
            continue;
        }
        if matches!(ch, b'\'' | b'"' | b'`') {
            i = skip_string(bytes, i);
            last = Some(ch);
            continue;
        }
        if ch == b'/' && (last.is_none() || last.is_some_and(is_regex_preceder)) {
            i = skip_regex_literal(bytes, i);
            last = Some(b'/');
            continue;
        }
        if !matches!(ch, b' ' | b'\n' | b'\t' | b'\r') {
            last = Some(ch);
        }
        // Advance to next UTF-8 boundary cleanly.
        if ch < 0x80 {
            i += 1;
        } else {
            let ch_len = source[i..].chars().next().map_or(1, char::len_utf8);
            i += ch_len;
        }
    }
    out.push_str(&source[from..]);
    out
}

fn is_html_file(path: &str) -> bool {
    let lower = path.to_ascii_lowercase();
    lower.ends_with(".html") || lower.ends_with(".htm")
}

#[derive(Debug, Default)]
struct HtmlScripts {
    sources: Vec<String>,
    inline_code: bool,
}

fn find_ascii_case_insensitive(haystack: &str, needle_lower: &str, from: usize) -> Option<usize> {
    let hay = haystack.as_bytes();
    let ned = needle_lower.as_bytes();
    if ned.is_empty() || from + ned.len() > hay.len() {
        return None;
    }
    for i in from..=(hay.len() - ned.len()) {
        if hay[i..i + ned.len()]
            .iter()
            .zip(ned.iter())
            .all(|(h, n)| h.to_ascii_lowercase() == *n)
        {
            return Some(i);
        }
    }
    None
}

fn parse_script_src_attr(attrs: &str) -> Option<String> {
    let bytes = attrs.as_bytes();
    let mut i = 0usize;
    while i < bytes.len() {
        let ch = attrs[i..].chars().next()?;
        if is_js_whitespace(ch) {
            let after_ws = i + ch.len_utf8();
            if after_ws + 3 <= bytes.len()
                && bytes[after_ws..after_ws + 3].eq_ignore_ascii_case(b"src")
            {
                let mut j = after_ws + 3;
                while j < bytes.len() {
                    let c = attrs[j..].chars().next()?;
                    if is_js_whitespace(c) {
                        j += c.len_utf8();
                    } else {
                        break;
                    }
                }
                if j < bytes.len() && bytes[j] == b'=' {
                    j += 1;
                    while j < bytes.len() {
                        let c = attrs[j..].chars().next()?;
                        if is_js_whitespace(c) {
                            j += c.len_utf8();
                        } else {
                            break;
                        }
                    }
                    if j < bytes.len() && (bytes[j] == b'"' || bytes[j] == b'\'') {
                        let quote = bytes[j];
                        let start = j + 1;
                        if let Some(rel_end) = attrs[start..].find(quote as char) {
                            return Some(attrs[start..start + rel_end].to_string());
                        }
                    } else if j < bytes.len() {
                        let start = j;
                        while j < bytes.len() {
                            let c = attrs[j..].chars().next()?;
                            if is_js_whitespace(c) || c == '>' {
                                break;
                            }
                            j += c.len_utf8();
                        }
                        if j > start {
                            return Some(attrs[start..j].to_string());
                        }
                    }
                }
            }
        }
        i += ch.len_utf8();
    }
    None
}

fn html_scripts(html: &str) -> HtmlScripts {
    let mut sources = Vec::new();
    let mut inline_code = false;
    let mut at = find_ascii_case_insensitive(html, "<script", 0);
    while let Some(pos) = at {
        let Some(rel_tag_end) = html[pos..].find('>') else {
            break;
        };
        let tag_end = pos + rel_tag_end;
        let attrs = &html[pos + "<script".len()..tag_end];
        let close = find_ascii_case_insensitive(html, "</script", tag_end);
        if let Some(src) = parse_script_src_attr(attrs) {
            sources.push(src);
        } else {
            let body_end = close.unwrap_or(html.len());
            if !trim_js(&html[tag_end + 1..body_end]).is_empty() {
                inline_code = true;
            }
        }
        let Some(close_pos) = close else {
            break;
        };
        at = find_ascii_case_insensitive(html, "<script", close_pos + "</script".len());
    }
    HtmlScripts {
        sources,
        inline_code,
    }
}

fn is_url_or_protocol_relative(source: &str) -> bool {
    if source.starts_with("//") {
        return true;
    }
    let bytes = source.as_bytes();
    if bytes.is_empty() || !bytes[0].is_ascii_alphabetic() {
        return false;
    }
    for &b in &bytes[1..] {
        if b == b':' {
            return true;
        }
        if !(b.is_ascii_alphanumeric() || matches!(b, b'_' | b'+' | b'.' | b'-')) {
            return false;
        }
    }
    false
}

fn is_word_byte(b: u8) -> bool {
    b.is_ascii_alphanumeric() || b == b'_'
}

fn skip_js_ws(s: &str, mut i: usize) -> usize {
    while i < s.len() {
        let Some(ch) = s[i..].chars().next() else {
            break;
        };
        if is_js_whitespace(ch) {
            i += ch.len_utf8();
        } else {
            break;
        }
    }
    i
}

/// Scans `code` for `RELATIVE_IMPORT` matches:
/// `/(?:\bfrom\s*|\bimport\s*\(\s*|\bimport\s+|\brequire\(\s*)['"](\.{1,2}\/[^'"\s]+)['"]/g`
fn extract_relative_imports(code: &str) -> Vec<String> {
    let bytes = code.as_bytes();
    let mut out = Vec::new();
    let mut i = 0usize;
    while i < bytes.len() {
        let word_boundary = i == 0 || !is_word_byte(bytes[i - 1]);
        let after_prefix = if word_boundary && code[i..].starts_with("from") {
            let j = i + 4;
            if j < bytes.len() && is_word_byte(bytes[j]) {
                None
            } else {
                Some(skip_js_ws(code, j))
            }
        } else if word_boundary && code[i..].starts_with("import") {
            let j = i + 6;
            if j < bytes.len() && is_word_byte(bytes[j]) {
                None
            } else {
                let ws1 = skip_js_ws(code, j);
                if ws1 < bytes.len() && bytes[ws1] == b'(' {
                    Some(skip_js_ws(code, ws1 + 1))
                } else if ws1 > j {
                    Some(ws1)
                } else {
                    None
                }
            }
        } else if word_boundary && code[i..].starts_with("require(") {
            Some(skip_js_ws(code, i + 8))
        } else {
            None
        };

        if let Some(qpos) = after_prefix
            && qpos < bytes.len()
            && (bytes[qpos] == b'\'' || bytes[qpos] == b'"')
        {
            let start = qpos + 1;
            let mut end = start;
            while end < bytes.len() {
                let ch = code[end..].chars().next().unwrap();
                if ch == '\'' || ch == '"' || is_js_whitespace(ch) {
                    break;
                }
                end += ch.len_utf8();
            }
            if end < bytes.len()
                && (bytes[end] == b'\'' || bytes[end] == b'"')
                && (code[start..end].starts_with("./") || code[start..end].starts_with("../"))
            {
                out.push(code[start..end].to_string());
                i = end + 1;
                continue;
            }
        }

        if bytes[i] < 0x80 {
            i += 1;
        } else {
            i += code[i..].chars().next().map_or(1, char::len_utf8);
        }
    }
    out
}

fn extract_references(code: &str, scripts: Option<&HtmlScripts>) -> Vec<String> {
    let mut refs = extract_relative_imports(code);
    if let Some(s) = scripts {
        for source in &s.sources {
            if !is_url_or_protocol_relative(source) {
                refs.push(source.clone());
            }
        }
    }
    refs
}

/// Resolves a reference against a plugin file (a leading `/` is the plugin root); `None` outside it.
pub fn resolve_in_plugin(from: &str, reference: &str) -> Option<String> {
    let rooted = reference.starts_with('/');
    let mut parts: Vec<&str> = if rooted {
        Vec::new()
    } else {
        let mut p: Vec<&str> = from.split('/').collect();
        p.pop();
        p
    };
    let clean = reference.split(['?', '#']).next().unwrap_or("");
    for part in clean.split('/') {
        if part == ".." {
            parts.pop()?;
        } else if part != "." && !part.is_empty() {
            parts.push(part);
        }
    }
    if parts.is_empty() {
        None
    } else {
        Some(parts.join("/"))
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum HostCallKind {
    Call,
    Has,
}

#[derive(Debug, Clone, PartialEq, Eq)]
struct RawHostCallMatch {
    kind: HostCallKind,
    name: String,
}

/// Scans `code` for `HOST_CALL` and `ANY_HAS_CALL` without backtracking regexes.
fn scan_code_host_calls(code: &str) -> (Vec<RawHostCallMatch>, bool) {
    let bytes = code.as_bytes();
    let mut matches = Vec::new();
    let mut any_has = false;
    let mut i = 0usize;
    while i < bytes.len() {
        let word_boundary = i == 0 || !is_word_byte(bytes[i - 1]);
        if word_boundary && code[i..].starts_with("host") {
            let mut j = i + 4;
            if j < bytes.len() && is_word_byte(bytes[j]) {
                i += 1;
                continue;
            }
            j = skip_js_ws(code, j);
            if j < bytes.len() && bytes[j] == b'?' {
                j += 1;
            }
            if j < bytes.len() && bytes[j] == b'.' {
                j = skip_js_ws(code, j + 1);
                let kind = if code[j..].starts_with("call") {
                    j += 4;
                    Some(HostCallKind::Call)
                } else if code[j..].starts_with("has") {
                    j += 3;
                    Some(HostCallKind::Has)
                } else {
                    None
                };
                if let Some(kind) = kind {
                    j = skip_js_ws(code, j);
                    if j + 1 < bytes.len() && bytes[j] == b'?' && bytes[j + 1] == b'.' {
                        j = skip_js_ws(code, j + 2);
                    }
                    if j < bytes.len() && bytes[j] == b'(' {
                        if kind == HostCallKind::Has {
                            any_has = true;
                        }
                        let arg_start = skip_js_ws(code, j + 1);
                        if arg_start < bytes.len()
                            && matches!(bytes[arg_start], b'\'' | b'"' | b'`')
                        {
                            let quote = bytes[arg_start];
                            let name_start = arg_start + 1;
                            if let Some((name, end_pos)) = parse_dotted_method_name(bytes, name_start)
                                && end_pos < bytes.len()
                                && bytes[end_pos] == quote
                            {
                                matches.push(RawHostCallMatch { kind, name });
                                i = end_pos + 1;
                                continue;
                            }
                        }
                    }
                }
            }
        }
        if bytes[i] < 0x80 {
            i += 1;
        } else {
            i += code[i..].chars().next().map_or(1, char::len_utf8);
        }
    }
    (matches, any_has)
}

/// Parses `[A-Za-z]\w*(?:\.\w+)+` starting at `start`.
fn parse_dotted_method_name(bytes: &[u8], start: usize) -> Option<(String, usize)> {
    if start >= bytes.len() || !bytes[start].is_ascii_alphabetic() {
        return None;
    }
    let mut i = start + 1;
    while i < bytes.len() && is_word_byte(bytes[i]) {
        i += 1;
    }
    let mut dots = 0usize;
    while i < bytes.len() && bytes[i] == b'.' {
        let seg_start = i + 1;
        if seg_start >= bytes.len() || !is_word_byte(bytes[seg_start]) {
            return None;
        }
        i = seg_start + 1;
        while i < bytes.len() && is_word_byte(bytes[i]) {
            i += 1;
        }
        dots += 1;
    }
    if dots == 0 {
        return None;
    }
    let name = std::str::from_utf8(&bytes[start..i]).ok()?.to_string();
    Some((name, i))
}

enum CodeRead {
    Text(String),
    Skipped(String),
    Missing,
}

fn read_plugin_code(
    root: &Path,
    root_real: &Path,
    manifest_path: &str,
    max_bytes: usize,
) -> CodeRead {
    let mut candidate = PathBuf::from(root);
    for seg in manifest_path.split('/') {
        candidate.push(seg);
    }
    let Ok(real) = fs::canonicalize(&candidate) else {
        return CodeRead::Missing;
    };
    if path_inside_plugin_root(root_real, &real).is_none() {
        return CodeRead::Skipped("a symlink takes it outside the plugin".to_string());
    }
    let Ok(meta) = fs::metadata(&real) else {
        return CodeRead::Missing;
    };
    if !meta.is_file() {
        return CodeRead::Missing;
    }
    if meta.len() > max_bytes as u64 {
        return CodeRead::Skipped(format!("larger than {max_bytes} bytes"));
    }
    let Ok(file) = File::open(&real) else {
        return CodeRead::Missing;
    };
    let mut bytes = Vec::with_capacity(meta.len() as usize);
    if file
        .take(max_bytes as u64 + 1)
        .read_to_end(&mut bytes)
        .is_err()
    {
        return CodeRead::Missing;
    }
    if bytes.len() > max_bytes {
        return CodeRead::Skipped(format!("larger than {max_bytes} bytes"));
    }
    CodeRead::Text(String::from_utf8_lossy(&bytes).into_owned())
}

#[derive(Debug, Clone)]
struct HostCall {
    name: String,
    file: String,
    surface: PluginSurface,
}

struct ScanState<'a> {
    root_dir: &'a Path,
    root_real: &'a Path,
    notes: Vec<String>,
    codes: HashMap<String, Option<String>>,
    files: usize,
    bytes: usize,
    attempts: usize,
    truncated: bool,
}

impl<'a> ScanState<'a> {
    fn new(root_dir: &'a Path, root_real: &'a Path) -> Self {
        Self {
            root_dir,
            root_real,
            notes: Vec::new(),
            codes: HashMap::new(),
            files: 0,
            bytes: 0,
            attempts: 0,
            truncated: false,
        }
    }

    fn load(&mut self, path: &str) -> Option<String> {
        if let Some(cached) = self.codes.get(path) {
            return cached.clone();
        }
        let budget = MAX_FILE_BYTES.min(MAX_TOTAL_BYTES.saturating_sub(self.bytes));
        if self.files >= MAX_SCANNED_FILES || budget == 0 || self.attempts >= MAX_READ_ATTEMPTS {
            self.truncated = true;
            return None;
        }
        self.attempts += 1;
        let code = match read_plugin_code(self.root_dir, self.root_real, path, budget) {
            CodeRead::Text(text) => {
                self.files += 1;
                // Align with JS `text.length` UTF-16 code unit accounting (BUG-006).
                self.bytes = self.bytes.saturating_add(text.encode_utf16().count());
                Some(strip_script_comments(&text, is_html_file(path)))
            }
            CodeRead::Skipped(reason) => {
                self.notes
                    .push(format!("{path}: host calls not checked: {reason}"));
                None
            }
            CodeRead::Missing => None,
        };
        self.codes.insert(path.to_string(), code.clone());
        code
    }
}

/// Scans plugin entrypoints and imported files under `root_dir` and evaluates Host API findings.
pub fn validate_plugin_host_calls(
    root_dir: &Path,
    entries: &[HostCallScanEntry],
    declared_engine: &str,
    host_api: &HostApiCatalog,
) -> Result<PluginHostCallFindings, ManifestError> {
    let root_real = fs::canonicalize(root_dir)?;
    let namespaces: HashSet<&str> = host_api.namespaces.iter().map(String::as_str).collect();

    let mut calls: Vec<HostCall> = Vec::new();
    let mut guarded: HashSet<String> = HashSet::new();
    let mut detects = false;
    let mut queued = 0usize;
    let mut state = ScanState::new(root_dir, &root_real);

    let mut visited: HashSet<String> = HashSet::new();
    for entry in entries {
        let mut queue: VecDeque<(String, PluginSurface)> = VecDeque::new();
        queue.push_back((entry.file.clone(), entry.surface));
        let mut followed = 0usize;
        let mut entry_scripts: Option<HtmlScripts> = None;

        while let Some((file, surface)) = queue.pop_front() {
            if state.truncated {
                break;
            }
            let is_entry = file == entry.file;
            let visit_key = format!("{}:{file}", surface.key());
            if visited.contains(&visit_key) {
                if !is_entry {
                    followed += 1;
                }
                continue;
            }
            visited.insert(visit_key);
            let Some(code) = state.load(&file) else {
                continue;
            };
            if !is_entry {
                followed += 1;
            }
            let (raw_calls, has_any) = scan_code_host_calls(&code);
            if has_any {
                detects = true;
            }
            for raw in raw_calls {
                let ns = raw.name.split('.').next().unwrap_or("");
                if !namespaces.contains(ns) {
                    continue;
                }
                match raw.kind {
                    HostCallKind::Has => {
                        guarded.insert(raw.name);
                    }
                    HostCallKind::Call => {
                        calls.push(HostCall {
                            name: raw.name,
                            file: file.clone(),
                            surface,
                        });
                    }
                }
            }
            let scripts = if is_html_file(&file) {
                Some(html_scripts(&code))
            } else {
                None
            };
            let refs = extract_references(&code, scripts.as_ref());
            if is_entry {
                entry_scripts = scripts;
            }
            let mut seen = 0usize;
            for reference in refs {
                seen += 1;
                if seen > MAX_REFERENCES_PER_FILE || queued >= MAX_QUEUED || state.truncated {
                    state.truncated = true;
                    break;
                }
                let Some(base) = resolve_in_plugin(&file, &reference) else {
                    continue;
                };
                for suffix in IMPORT_SUFFIXES {
                    let probe = format!("{base}{suffix}");
                    if state.load(&probe).is_some() {
                        queue.push_back((probe, surface));
                        queued += 1;
                        break;
                    }
                }
            }
        }
        if let Some(scripts) = entry_scripts
            && followed == 0
            && !scripts.inline_code
        {
            state.notes.push(format!(
                "{}: loads no script this check could read, so its host calls were not checked",
                entry.file
            ));
        }
    }

    if state.truncated {
        state.notes.push(format!(
            "host calls were checked in the first {MAX_SCANNED_FILES} files ({} MiB, {MAX_READ_ATTEMPTS} lookups) the entries load; the rest were not checked",
            MAX_TOTAL_BYTES / 1024 / 1024
        ));
    }

    let declared = declared_engine.strip_prefix(">=").unwrap_or(declared_engine);
    let has_since_range = format!(">={}", host_api.has_since);
    let guard_works = satisfies_tavro_engine_range(declared, &has_since_range);
    let this_host_api = format!("Host API {}.{}", host_api.major, host_api.minor);

    let mut errors: Vec<String> = Vec::new();
    let mut warnings: Vec<String> = Vec::new();

    for call in first_per(&calls, |c| c.name.clone()) {
        let spec = host_api.methods.get(&call.name);
        let failure = match spec {
            None => Some(format!(
                "{}: calls host method \"{}\", which Tavro's {this_host_api} does not have; it is unreleased or misspelled",
                call.file, call.name
            )),
            Some(s) if s.proposed => Some(format!(
                "{}: calls proposed host method \"{}\"; only development plugins (tavro plugin dev) may call it until it is released",
                call.file, call.name
            )),
            Some(_) => None,
        };
        if let Some(fail_msg) = failure {
            if guard_works && guarded.contains(&call.name) {
                warnings.push(format!(
                    "{fail_msg}; the tavro.host.has('{}') guard skips it",
                    call.name
                ));
            } else if guard_works && detects && spec.is_none() {
                warnings.push(format!(
                    "{fail_msg}; the plugin calls tavro.host.has, which may guard it"
                ));
            } else {
                errors.push(fail_msg);
            }
        } else if let Some(s) = spec
            && let Some(dep_since) = s.deprecated_since
        {
            warnings.push(format!(
                "deprecated host method {}: called in {}; deprecated since Host API {}.{}, it keeps working until the next major",
                call.name, call.file, host_api.major, dep_since
            ));
        }
    }

    for call in first_per(&calls, |c| format!("{}:{}", c.surface.key(), c.name)) {
        let Some(spec) = host_api.methods.get(&call.name) else {
            continue;
        };
        if spec.proposed {
            continue;
        }
        if !spec.surfaces.contains(&call.surface) {
            let surface_list = spec
                .surfaces
                .iter()
                .map(|s| s.key())
                .collect::<Vec<_>>()
                .join(", ");
            warnings.push(format!(
                "{}: calls host method \"{}\" from {}, which cannot call it (surfaces: {surface_list})",
                call.file,
                call.name,
                call.surface.label()
            ));
            continue;
        }
        let needs = spec
            .release_by_surface
            .get(call.surface.key())
            .and_then(|v| v.as_deref());
        if let Some(needs) = needs {
            let needs_range = format!(">={needs}");
            if !satisfies_tavro_engine_range(declared, &needs_range)
                && !(guard_works && guarded.contains(&call.name))
            {
                let suffix = if guard_works {
                    String::new()
                } else {
                    format!(
                        " and engines.tavro >={}, where tavro.host.has arrived",
                        host_api.has_since
                    )
                };
                warnings.push(format!(
                    "engines.tavro: must be at least >={needs}, because {} calls host method \"{}\", which needs Tavro {needs}; or guard the call with tavro.host.has('{}'){suffix}",
                    call.file, call.name, call.name
                ));
            }
        }
    }

    warnings.extend(state.notes);
    Ok(PluginHostCallFindings { errors, warnings })
}

fn first_per<F>(calls: &[HostCall], key_of: F) -> Vec<&HostCall>
where
    F: Fn(&HostCall) -> String,
{
    let mut seen: HashSet<String> = HashSet::new();
    let mut out = Vec::new();
    for call in calls {
        let key = key_of(call);
        if seen.insert(key) {
            out.push(call);
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::tempdir;

    fn sample_catalog() -> HostApiCatalog {
        let mut methods = HashMap::new();
        methods.insert(
            "workspace.readContext".to_string(),
            HostApiMethodSpec {
                proposed: false,
                deprecated_since: None,
                surfaces: vec![
                    PluginSurface::Worker,
                    PluginSurface::Panel,
                    PluginSurface::Editor,
                ],
                release_by_surface: HashMap::from([
                    ("worker".to_string(), Some("1.4.200".to_string())),
                    ("panel".to_string(), Some("1.4.246".to_string())),
                    ("editor".to_string(), Some("1.4.246".to_string())),
                ]),
            },
        );
        methods.insert(
            "shell.openExternal".to_string(),
            HostApiMethodSpec {
                proposed: false,
                deprecated_since: None,
                surfaces: vec![PluginSurface::Panel, PluginSurface::Editor],
                release_by_surface: HashMap::from([
                    ("panel".to_string(), Some("1.4.251".to_string())),
                    ("editor".to_string(), Some("1.4.251".to_string())),
                ]),
            },
        );
        methods.insert(
            "workspace.futureMethod".to_string(),
            HostApiMethodSpec {
                proposed: true,
                deprecated_since: None,
                surfaces: vec![PluginSurface::Worker],
                release_by_surface: HashMap::new(),
            },
        );
        HostApiCatalog {
            major: 1,
            minor: 10,
            has_since: "1.4.256".to_string(),
            namespaces: vec!["workspace".to_string(), "shell".to_string()],
            methods,
        }
    }

    #[test]
    fn manifest_file_prefers_tavro_and_rejects_conflicting_legacy() {
        let dir = tempdir().unwrap();
        fs::write(dir.path().join(LEGACY_PLUGIN_MANIFEST_FILENAME), "{}\n").unwrap();
        let (name, text) = read_plugin_manifest_text(dir.path()).unwrap();
        assert_eq!(name, LEGACY_PLUGIN_MANIFEST_FILENAME);
        assert_eq!(text, "{}\n");

        fs::write(dir.path().join(PLUGIN_MANIFEST_FILENAME), "{}\n").unwrap();
        let (name, text) = read_plugin_manifest_text(dir.path()).unwrap();
        assert_eq!(name, PLUGIN_MANIFEST_FILENAME);
        assert_eq!(text, "{}\n");

        fs::write(
            dir.path().join(PLUGIN_MANIFEST_FILENAME),
            "{\"engines\":{\"tavro\":\">=1.0.0\"}}",
        )
        .unwrap();
        let err = read_plugin_manifest_text(dir.path()).unwrap_err();
        assert!(err.to_string().contains("exist with different contents"));
    }

    #[test]
    fn manifest_json_boundaries_checks_object_and_engine_range() {
        assert!(
            validate_manifest_json_boundaries(r#"{"engines":{"tavro":">=1.4.256"}}"#).is_ok()
        );
        assert!(validate_manifest_json_boundaries("[]").is_err());
        assert!(
            validate_manifest_json_boundaries(r#"{"engines":{"tavro":"^1.4.0"}}"#).is_err()
        );
    }

    #[test]
    fn engine_range_comparison_matches_semver_prerelease() {
        assert!(satisfies_tavro_engine_range("1.4.256", ">=1.4.256"));
        assert!(!satisfies_tavro_engine_range("1.4.256-rc.1", ">=1.4.256"));
        assert!(satisfies_tavro_engine_range("1.4.256+build.5", ">=1.4.256"));
        assert!(satisfies_tavro_engine_range("1.5.0-rc.1", ">=1.4.256"));
    }

    #[test]
    fn strip_comments_preserves_strings_and_regex_literals() {
        let input = r#"
// host.call('workspace.missing')
const u = "https://example.com//keep";
const r = /foo\/\/bar/; /* host.call('workspace.block') */
tavro.host.call('workspace.readContext');
"#;
        let stripped = strip_script_comments(input, false);
        assert!(!stripped.contains("workspace.missing"));
        assert!(!stripped.contains("workspace.block"));
        assert!(stripped.contains("https://example.com//keep"));
        assert!(stripped.contains("workspace.readContext"));
    }

    #[test]
    fn validate_host_calls_detects_unknown_surface_and_guards() {
        let dir = tempdir().unwrap();
        fs::write(
            dir.path().join("worker.js"),
            r#"
import './helper';
tavro.host.call('shell.openExternal');
if (tavro.host.has('workspace.futureMethod')) {
  tavro.host.call('workspace.futureMethod');
}
"#,
        )
        .unwrap();
        fs::write(
            dir.path().join("helper.js"),
            r#"tavro.host.call('workspace.unknownOp');"#,
        )
        .unwrap();

        let findings = validate_plugin_host_calls(
            dir.path(),
            &[HostCallScanEntry {
                file: "worker.js".to_string(),
                surface: PluginSurface::Worker,
            }],
            ">=1.4.256",
            &sample_catalog(),
        )
        .unwrap();

        // Unknown op is downgraded to warning because plugin calls tavro.host.has and engine >= 1.4.256.
        assert!(findings.errors.is_empty());
        assert!(
            findings
                .warnings
                .iter()
                .any(|w| w.contains("workspace.futureMethod") && w.contains("guard skips it"))
        );
        assert!(
            findings
                .warnings
                .iter()
                .any(|w| w.contains("workspace.unknownOp") && w.contains("may guard it"))
        );
        assert!(
            findings
                .warnings
                .iter()
                .any(|w| w.contains("shell.openExternal") && w.contains("cannot call it"))
        );
    }

    #[cfg(unix)]
    #[test]
    fn validate_host_calls_skips_symlink_escaping_plugin_root() {
        let outer = tempdir().unwrap();
        let plugin = outer.path().join("plugin");
        fs::create_dir_all(&plugin).unwrap();
        let secret = outer.path().join("secret.js");
        fs::write(&secret, "tavro.host.call('workspace.nope');").unwrap();
        std::os::unix::fs::symlink(&secret, plugin.join("escape.js")).unwrap();
        fs::write(plugin.join("worker.js"), "import './escape.js';").unwrap();

        let findings = validate_plugin_host_calls(
            &plugin,
            &[HostCallScanEntry {
                file: "worker.js".to_string(),
                surface: PluginSurface::Worker,
            }],
            ">=1.4.256",
            &sample_catalog(),
        )
        .unwrap();

        assert!(findings.errors.is_empty());
        assert!(
            findings
                .warnings
                .iter()
                .any(|w| w.contains("a symlink takes it outside the plugin"))
        );
    }
}
