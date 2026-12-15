//! Bounded recursive OpenSSH `Include` expander with lexical glob ordering and cycle detection.
//!
//! Matches `src/main/ssh/config/ssh-config-include-expander.ts` while enforcing
//! explicit BUG-001 caps on file size, glob matches, recursion depth, total
//! expanded files, and total output bytes.

use crate::text::{is_js_whitespace, js_trim_start};
use serde::{Deserialize, Serialize};
use std::{
    collections::{BTreeMap, HashMap},
    fs,
    path::{Path, PathBuf},
};

pub const MAX_INCLUDE_GLOB_MATCHES: usize = 256;
pub const MAX_INCLUDE_FILE_BYTES: u64 = 1024 * 1024;
pub const MAX_INCLUDE_DEPTH: usize = 32;
pub const MAX_INCLUDE_FILES: usize = 512;
pub const MAX_INCLUDE_OUTPUT_BYTES: usize = 16 * 1024 * 1024;

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SshIncludeExpandRequest {
    pub config_path: String,
    pub home: String,
    pub username: String,
    #[serde(default)]
    pub uid: Option<String>,
    pub hostname: String,
    pub short_hostname: String,
    #[serde(default)]
    pub env: BTreeMap<String, String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct SshIncludeExpandResult {
    pub text: String,
    pub warnings: Vec<String>,
    pub expanded_files: usize,
}

struct ExpandState<'a> {
    req: &'a SshIncludeExpandRequest,
    is_win_path: bool,
    root_dir: String,
    cache: HashMap<PathBuf, String>,
    warnings: Vec<String>,
    expanded_files: usize,
    output_bytes: usize,
    output_limit_hit: bool,
}

pub fn expand_ssh_config_includes(req: &SshIncludeExpandRequest) -> SshIncludeExpandResult {
    let is_win_path = is_windows_style_path(&req.config_path);
    let root_dir = path_dirname(&req.config_path, is_win_path);
    let mut state = ExpandState {
        req,
        is_win_path,
        root_dir,
        cache: HashMap::new(),
        warnings: Vec::new(),
        expanded_files: 0,
        output_bytes: 0,
        output_limit_hit: false,
    };

    let mut active_stack = Vec::new();
    let mut expanded_lines = Vec::new();
    expand_file(&req.config_path, &mut state, &mut active_stack, &mut expanded_lines);

    SshIncludeExpandResult {
        text: expanded_lines.join("\n"),
        warnings: state.warnings,
        expanded_files: state.expanded_files,
    }
}

fn expand_file(
    file_path: &str,
    state: &mut ExpandState<'_>,
    active_stack: &mut Vec<PathBuf>,
    out_lines: &mut Vec<String>,
) {
    if state.output_limit_hit {
        return;
    }
    if active_stack.len() >= MAX_INCLUDE_DEPTH {
        state.warnings.push(format!(
            "[ssh] Skipping SSH config include \"{file_path}\": recursion depth exceeded {MAX_INCLUDE_DEPTH}"
        ));
        return;
    }
    if state.expanded_files >= MAX_INCLUDE_FILES {
        state.warnings.push(format!(
            "[ssh] Skipping SSH config include \"{file_path}\": expanded file count exceeded {MAX_INCLUDE_FILES}"
        ));
        return;
    }

    let Ok(canonical_path) = fs::canonicalize(file_path) else {
        return;
    };
    if active_stack.contains(&canonical_path) {
        return;
    }

    let Some(raw_content) = read_cached_file(&canonical_path, file_path, state) else {
        return;
    };

    state.expanded_files += 1;
    active_stack.push(canonical_path);

    for line in split_crlf_lines(&raw_content) {
        if state.output_limit_hit {
            break;
        }
        if let Some(include_args) = parse_include_directive(line) {
            for include_arg in include_args {
                let matched_paths = resolve_include_paths(&include_arg, state);
                for matched_path in matched_paths {
                    expand_file(&matched_path, state, active_stack, out_lines);
                    if state.output_limit_hit {
                        break;
                    }
                }
            }
            continue;
        }

        let added = line.len() + usize::from(!out_lines.is_empty());
        if state.output_bytes + added > MAX_INCLUDE_OUTPUT_BYTES {
            state.output_limit_hit = true;
            state.warnings.push(format!(
                "[ssh] Stopped expanding SSH config includes: output exceeded {MAX_INCLUDE_OUTPUT_BYTES} bytes"
            ));
            break;
        }
        state.output_bytes += added;
        out_lines.push(line.to_string());
    }

    active_stack.pop();
}

fn split_crlf_lines(raw: &str) -> Vec<&str> {
    // Matches JS `rawContent.split(/\r?\n/)` including trailing empty element after trailing `\n`.
    let mut lines = Vec::new();
    let bytes = raw.as_bytes();
    let mut start = 0usize;
    let mut i = 0usize;
    while i < bytes.len() {
        if bytes[i] == b'\n' {
            let end = if i > start && bytes[i - 1] == b'\r' {
                i - 1
            } else {
                i
            };
            lines.push(&raw[start..end]);
            start = i + 1;
        }
        i += 1;
    }
    lines.push(&raw[start..]);
    lines
}

fn read_cached_file(
    canonical_path: &Path,
    display_path: &str,
    state: &mut ExpandState<'_>,
) -> Option<String> {
    if let Some(cached) = state.cache.get(canonical_path) {
        return Some(cached.clone());
    }

    let meta = match fs::metadata(canonical_path) {
        Ok(m) => m,
        Err(_) => return None,
    };
    if !meta.is_file() {
        state.warnings.push(format!(
            "[ssh] Skipping SSH config include \"{display_path}\": not a regular file"
        ));
        return None;
    }
    if meta.len() > MAX_INCLUDE_FILE_BYTES {
        state.warnings.push(format!(
            "[ssh] Skipping SSH config include \"{display_path}\": size {} exceeds {MAX_INCLUDE_FILE_BYTES} bytes",
            meta.len()
        ));
        return None;
    }

    let content = fs::read_to_string(canonical_path).ok()?;
    state.cache.insert(canonical_path.to_path_buf(), content.clone());
    Some(content)
}

pub fn parse_include_directive(line: &str) -> Option<Vec<String>> {
    let trimmed = js_trim_start(line);
    if trimmed.is_empty() || trimmed.starts_with('#') {
        return None;
    }

    let key_end = trimmed
        .find(|c: char| c == '=' || is_js_whitespace(c))
        .unwrap_or(trimmed.len());
    let keyword = &trimmed[..key_end];
    if !keyword.eq_ignore_ascii_case("include") {
        return None;
    }

    let after_key = &trimmed[key_end..];
    if after_key.is_empty() {
        return None;
    }
    let after_ws = js_trim_start(after_key);
    let rest = if let Some(stripped) = after_ws.strip_prefix('=') {
        js_trim_start(stripped)
    } else if after_key.starts_with(is_js_whitespace) {
        after_ws
    } else {
        return None;
    };

    let args = split_quoted_arguments(rest);
    if args.is_empty() {
        None
    } else {
        Some(args)
    }
}

fn split_quoted_arguments(input: &str) -> Vec<String> {
    let mut args = Vec::new();
    let mut current = String::new();
    let mut in_quotes = false;
    let mut chars = input.chars().peekable();

    while let Some(ch) = chars.next() {
        if in_quotes && ch == '\\' && chars.peek() == Some(&'"') {
            chars.next();
            current.push('"');
            continue;
        }
        if ch == '"' {
            in_quotes = !in_quotes;
            continue;
        }
        if !in_quotes && ch == '#' {
            break;
        }
        if !in_quotes && is_js_whitespace(ch) {
            if !current.is_empty() {
                args.push(std::mem::take(&mut current));
            }
            continue;
        }
        current.push(ch);
    }

    if !current.is_empty() {
        args.push(current);
    }
    args
}

fn resolve_include_paths(pattern: &str, state: &mut ExpandState<'_>) -> Vec<String> {
    let Some(with_env) = expand_environment_variables(pattern, &state.req.env) else {
        return Vec::new();
    };
    let Some(with_tokens) = expand_include_tokens(&with_env, state.req) else {
        return Vec::new();
    };
    let absolute_pattern = resolve_include_pattern_path(
        &with_tokens,
        &state.req.home,
        &state.root_dir,
        state.is_win_path,
    );

    if has_glob_pattern(&absolute_pattern) {
        let mut matches = expand_glob(&absolute_pattern, state.is_win_path);
        // OpenSSH glob(3) orders matches bytewise/code-point lexically, not by locale collation.
        matches.sort();
        if matches.len() > MAX_INCLUDE_GLOB_MATCHES {
            state.warnings.push(format!(
                "[ssh] Include pattern \"{absolute_pattern}\" matched {} files; processing first {MAX_INCLUDE_GLOB_MATCHES}",
                matches.len()
            ));
            matches.truncate(MAX_INCLUDE_GLOB_MATCHES);
        }
        return matches;
    }

    if Path::new(&absolute_pattern).exists() {
        vec![absolute_pattern]
    } else {
        Vec::new()
    }
}

fn expand_environment_variables(input: &str, env: &BTreeMap<String, String>) -> Option<String> {
    if !input.contains("${") {
        return Some(input.to_string());
    }
    let mut output = String::with_capacity(input.len());
    let mut rest = input;
    while let Some(pos) = rest.find("${") {
        output.push_str(&rest[..pos]);
        let after = &rest[pos + 2..];
        let Some(end) = after.find('}') else {
            output.push_str(&rest[pos..]);
            return Some(output);
        };
        let name = &after[..end];
        if name.is_empty() {
            output.push_str("${}");
            rest = &after[end + 1..];
            continue;
        }
        let value = env.get(name)?;
        output.push_str(value);
        rest = &after[end + 1..];
    }
    output.push_str(rest);
    Some(output)
}

fn expand_include_tokens(input: &str, req: &SshIncludeExpandRequest) -> Option<String> {
    let mut output = String::with_capacity(input.len());
    let mut chars = input.chars();
    while let Some(ch) = chars.next() {
        if ch != '%' {
            output.push(ch);
            continue;
        }
        let Some(token) = chars.next() else {
            output.push('%');
            break;
        };
        match token {
            '%' => output.push('%'),
            'h' | 'n' | 'p' | 'r' | 'j' | 'k' | 'C' => return None,
            'd' => output.push_str(&req.home),
            'u' => output.push_str(&req.username),
            'i' => {
                let uid = req.uid.as_deref().filter(|s| !s.is_empty())?;
                output.push_str(uid);
            }
            'l' => output.push_str(&req.hostname),
            'L' => output.push_str(&req.short_hostname),
            other => {
                output.push('%');
                output.push(other);
            }
        }
    }
    Some(output)
}

fn is_windows_style_path(path: &str) -> bool {
    let bytes = path.as_bytes();
    (bytes.len() >= 3
        && bytes[0].is_ascii_alphabetic()
        && bytes[1] == b':'
        && (bytes[2] == b'\\' || bytes[2] == b'/'))
        || path.starts_with("\\\\")
}

fn path_dirname(path: &str, is_win: bool) -> String {
    if is_win {
        let normalized = path.replace('/', "\\");
        match normalized.rfind('\\') {
            Some(0) => "\\".to_string(),
            Some(pos) => normalized[..pos].to_string(),
            None => ".".to_string(),
        }
    } else {
        match path.rfind('/') {
            Some(0) => "/".to_string(),
            Some(pos) => path[..pos].to_string(),
            None => ".".to_string(),
        }
    }
}

fn resolve_include_pattern_path(
    input: &str,
    home: &str,
    root_dir: &str,
    is_win: bool,
) -> String {
    let joined = if input == "~" {
        home.to_string()
    } else if let Some(rest) = input.strip_prefix("~/").or_else(|| input.strip_prefix("~\\")) {
        join_paths(home, rest, is_win)
    } else if is_absolute_path(input, is_win) {
        input.to_string()
    } else {
        join_paths(root_dir, input, is_win)
    };
    normalize_path(&joined, is_win)
}

fn is_absolute_path(path: &str, is_win: bool) -> bool {
    if is_win {
        is_windows_style_path(path) || path.starts_with('/') || path.starts_with('\\')
    } else {
        path.starts_with('/')
    }
}

fn join_paths(base: &str, rel: &str, is_win: bool) -> String {
    let sep = if is_win { '\\' } else { '/' };
    let trimmed_base = base.trim_end_matches(['/', '\\']);
    let trimmed_rel = rel.trim_start_matches(['/', '\\']);
    if trimmed_base.is_empty() {
        format!("{sep}{trimmed_rel}")
    } else if trimmed_rel.is_empty() {
        trimmed_base.to_string()
    } else {
        format!("{trimmed_base}{sep}{trimmed_rel}")
    }
}

fn normalize_path(path: &str, is_win: bool) -> String {
    let sep = if is_win { '\\' } else { '/' };
    let unified = if is_win {
        path.replace('/', "\\")
    } else {
        path.to_string()
    };

    let (prefix, rest) = if is_win {
        if let Some(stripped) = unified.strip_prefix("\\\\") {
            ("\\\\", stripped)
        } else if unified.len() >= 2 && unified.as_bytes()[1] == b':' {
            let split = if unified.len() >= 3 && unified.as_bytes()[2] == b'\\' {
                3
            } else {
                2
            };
            (&unified[..split], &unified[split..])
        } else if let Some(stripped) = unified.strip_prefix('\\') {
            ("\\", stripped)
        } else {
            ("", unified.as_str())
        }
    } else if let Some(stripped) = unified.strip_prefix('/') {
        ("/", stripped)
    } else {
        ("", unified.as_str())
    };

    let mut stack: Vec<&str> = Vec::new();
    for segment in rest.split(sep) {
        if segment.is_empty() || segment == "." {
            continue;
        }
        if segment == ".." {
            if let Some(&last) = stack.last()
                && last != ".."
            {
                stack.pop();
                continue;
            }
            if prefix.is_empty() {
                stack.push("..");
            }
        } else {
            stack.push(segment);
        }
    }

    let joined = stack.join(&sep.to_string());
    if prefix.is_empty() {
        if joined.is_empty() {
            ".".to_string()
        } else {
            joined
        }
    } else {
        format!("{prefix}{joined}")
    }
}

fn has_glob_pattern(input: &str) -> bool {
    input.bytes().any(|b| matches!(b, b'*' | b'?' | b'['))
}

fn expand_glob(pattern: &str, is_win: bool) -> Vec<String> {
    let sep = if is_win { '\\' } else { '/' };
    let (prefix, rest) = if is_win {
        if pattern.len() >= 3 && pattern.as_bytes()[1] == b':' && pattern.as_bytes()[2] == b'\\' {
            (&pattern[..3], &pattern[3..])
        } else if let Some(stripped) = pattern.strip_prefix('\\') {
            ("\\", stripped)
        } else {
            ("", pattern)
        }
    } else if let Some(stripped) = pattern.strip_prefix('/') {
        ("/", stripped)
    } else {
        ("", pattern)
    };

    let segments: Vec<&str> = rest.split(sep).filter(|s| !s.is_empty()).collect();
    let start_dir = if prefix.is_empty() {
        PathBuf::from(".")
    } else {
        PathBuf::from(prefix)
    };

    let mut results = Vec::new();
    walk_glob(&start_dir, &segments, 0, &mut results, 0);
    results
}

const MAX_GLOB_WALK_NODES: usize = 16_384;

fn walk_glob(
    dir: &Path,
    segments: &[&str],
    seg_idx: usize,
    results: &mut Vec<String>,
    depth: usize,
) {
    if results.len() > MAX_INCLUDE_GLOB_MATCHES || depth > MAX_INCLUDE_DEPTH {
        return;
    }
    if seg_idx >= segments.len() {
        if dir.exists()
            && let Some(s) = dir.to_str()
        {
            results.push(s.to_string());
        }
        return;
    }

    let seg = segments[seg_idx];
    if seg == "**" {
        // Match zero directories
        walk_glob(dir, segments, seg_idx + 1, results, depth + 1);
        // Match one or more directories
        if let Ok(entries) = fs::read_dir(dir) {
            let mut subdirs: Vec<PathBuf> = entries
                .flatten()
                .filter_map(|e| {
                    let path = e.path();
                    if path.is_dir() { Some(path) } else { None }
                })
                .collect();
            subdirs.sort();
            for subdir in subdirs.into_iter().take(MAX_GLOB_WALK_NODES) {
                walk_glob(&subdir, segments, seg_idx, results, depth + 1);
                if results.len() > MAX_INCLUDE_GLOB_MATCHES {
                    break;
                }
            }
        }
        return;
    }

    if !has_glob_pattern(seg) {
        let next = dir.join(seg);
        if next.exists() {
            walk_glob(&next, segments, seg_idx + 1, results, depth + 1);
        }
        return;
    }

    let Ok(entries) = fs::read_dir(dir) else {
        return;
    };
    let mut matched: Vec<(String, PathBuf)> = Vec::new();
    for entry in entries.flatten().take(MAX_GLOB_WALK_NODES) {
        let name = entry.file_name();
        let Some(name_str) = name.to_str() else {
            continue;
        };
        // Standard POSIX glob does not match leading `.` unless pattern explicitly starts with `.`.
        if name_str.starts_with('.') && !seg.starts_with('.') {
            continue;
        }
        if glob_segment_matches(seg, name_str) {
            matched.push((name_str.to_string(), entry.path()));
        }
    }
    matched.sort_by(|a, b| a.0.cmp(&b.0));

    for (_, path) in matched {
        if seg_idx + 1 == segments.len() {
            if let Some(s) = path.to_str() {
                results.push(s.to_string());
            }
        } else if path.is_dir() {
            walk_glob(&path, segments, seg_idx + 1, results, depth + 1);
        }
        if results.len() > MAX_INCLUDE_GLOB_MATCHES {
            break;
        }
    }
}

/// Matches a single path segment against a POSIX glob pattern supporting `*`, `?`, and `[...]`.
pub fn glob_segment_matches(pattern: &str, text: &str) -> bool {
    let p: Vec<char> = pattern.chars().collect();
    let t: Vec<char> = text.chars().collect();
    glob_match_slice(&p, &t)
}

fn glob_match_slice(p: &[char], t: &[char]) -> bool {
    let mut pi = 0usize;
    let mut ti = 0usize;
    let mut star_pi: Option<usize> = None;
    let mut star_ti = 0usize;

    while ti < t.len() {
        if pi < p.len() {
            match p[pi] {
                '*' => {
                    star_pi = Some(pi);
                    star_ti = ti;
                    pi += 1;
                    continue;
                }
                '?' => {
                    pi += 1;
                    ti += 1;
                    continue;
                }
                '[' => {
                    if let Some((matched, next_pi)) = match_char_class(&p[pi..], t[ti]) {
                        if matched {
                            pi += next_pi;
                            ti += 1;
                            continue;
                        }
                    } else if p[pi] == t[ti] {
                        pi += 1;
                        ti += 1;
                        continue;
                    }
                }
                ch if ch == t[ti] => {
                    pi += 1;
                    ti += 1;
                    continue;
                }
                _ => {}
            }
        }

        if let Some(sp) = star_pi {
            pi = sp + 1;
            star_ti += 1;
            ti = star_ti;
        } else {
            return false;
        }
    }

    while pi < p.len() && p[pi] == '*' {
        pi += 1;
    }
    pi == p.len()
}

fn match_char_class(p: &[char], ch: char) -> Option<(bool, usize)> {
    if p.len() < 2 || p[0] != '[' {
        return None;
    }
    let mut idx = 1usize;
    let negated = if idx < p.len() && (p[idx] == '!' || p[idx] == '^') {
        idx += 1;
        true
    } else {
        false
    };
    let start = idx;
    let mut matched = false;
    while idx < p.len() {
        if p[idx] == ']' && idx > start {
            return Some((if negated { !matched } else { matched }, idx + 1));
        }
        if idx + 2 < p.len() && p[idx + 1] == '-' && p[idx + 2] != ']' {
            if ch >= p[idx] && ch <= p[idx + 2] {
                matched = true;
            }
            idx += 3;
        } else {
            if ch == p[idx] {
                matched = true;
            }
            idx += 1;
        }
    }
    None
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;
    use tempfile::TempDir;

    fn make_req(dir: &Path) -> SshIncludeExpandRequest {
        let mut env = BTreeMap::new();
        env.insert("EXTRA_CONF".into(), "from-env.conf".into());
        SshIncludeExpandRequest {
            config_path: dir.join("config").to_string_lossy().to_string(),
            home: dir.to_string_lossy().to_string(),
            username: "dev".into(),
            uid: Some("1001".into()),
            hostname: "box.example.com".into(),
            short_hostname: "box".into(),
            env,
        }
    }

    #[test]
    fn expands_glob_in_lexical_order_and_handles_cycles_and_repeats() {
        let tmp = TempDir::new().unwrap();
        let root = tmp.path();
        fs::create_dir_all(root.join("conf.d")).unwrap();
        fs::write(
            root.join("config"),
            "Include conf.d/*.conf\nInclude shared.conf shared.conf\nInclude cycle-a.conf\n",
        )
        .unwrap();
        fs::write(root.join("conf.d/20-b.conf"), "Host second\n").unwrap();
        fs::write(root.join("conf.d/10-a.conf"), "Host first\n").unwrap();
        fs::write(root.join("shared.conf"), "Host shared\n").unwrap();
        fs::write(root.join("cycle-a.conf"), "Include cycle-b.conf\nHost a\n").unwrap();
        fs::write(root.join("cycle-b.conf"), "Include cycle-a.conf\nHost b\n").unwrap();

        let res = expand_ssh_config_includes(&make_req(root));
        let hosts: Vec<&str> = res
            .text
            .lines()
            .filter(|l| l.starts_with("Host "))
            .collect();
        assert_eq!(
            hosts,
            vec!["Host first", "Host second", "Host shared", "Host shared", "Host b", "Host a"]
        );
    }

    #[test]
    fn expands_env_and_local_tokens_and_skips_target_tokens() {
        let tmp = TempDir::new().unwrap();
        let root = tmp.path();
        fs::create_dir_all(root.join("dev")).unwrap();
        fs::write(
            root.join("config"),
            "Include ${EXTRA_CONF} ${MISSING}\nInclude %u/%i.conf\nInclude %h/skip.conf\nInclude %%lit.conf\n",
        )
        .unwrap();
        fs::write(root.join("from-env.conf"), "Host env\n").unwrap();
        fs::write(root.join("dev/1001.conf"), "Host uid\n").unwrap();
        fs::write(root.join("%lit.conf"), "Host lit\n").unwrap();

        let res = expand_ssh_config_includes(&make_req(root));
        let hosts: Vec<&str> = res
            .text
            .lines()
            .filter(|l| l.starts_with("Host "))
            .collect();
        assert_eq!(hosts, vec!["Host env", "Host uid", "Host lit"]);
    }

    #[test]
    fn enforces_max_include_depth() {
        let tmp = TempDir::new().unwrap();
        let root = tmp.path();
        for i in 0..=MAX_INCLUDE_DEPTH + 2 {
            let next = i + 1;
            let body = if i <= MAX_INCLUDE_DEPTH + 1 {
                format!("Include f{next}.conf\nHost h{i}\n")
            } else {
                format!("Host h{i}\n")
            };
            let name = if i == 0 {
                "config".to_string()
            } else {
                format!("f{i}.conf")
            };
            fs::write(root.join(name), body).unwrap();
        }
        let res = expand_ssh_config_includes(&make_req(root));
        assert!(res.warnings.iter().any(|w| w.contains("recursion depth")));
        assert!(!res.text.contains(&format!("Host h{}", MAX_INCLUDE_DEPTH + 1)));
    }
}
