use std::sync::LazyLock;

use regex::Regex;

use crate::contract::js_whitespace;

const JS_SPACE: &str = r"[\x09-\x0d \u{00a0}\u{1680}\u{2000}-\u{200a}\u{2028}\u{2029}\u{202f}\u{205f}\u{3000}\u{feff}]";
const TAG: &str = "[redacted:labeled-kv]";

static PROVIDERS: LazyLock<Vec<(&str, Regex)>> = LazyLock::new(|| {
    [
        ("anthropic-key", r"sk-ant-[a-zA-Z0-9_-]{40,}".into()),
        ("openai-key", r"sk-(?:proj-)?[a-zA-Z0-9_-]{32,}".into()),
        ("github-token", r"gh[pousr]_[A-Za-z0-9]{36,}".into()),
        ("github-token", r"github_pat_[A-Za-z0-9_]{22,}".into()),
        ("aws-access-key-id", r"AKIA[0-9A-Z]{16}".into()),
        (
            "aws-secret-access-key",
            format!(r"(?i)aws_secret_access_key{JS_SPACE}*[:=]{JS_SPACE}*[A-Za-z0-9/+=]{{40}}"),
        ),
        (
            "jwt",
            r"eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}".into(),
        ),
        ("slack-token", r"xox[baprsoe]-[A-Za-z0-9-]{10,}".into()),
        (
            "pem",
            r"(?s)-----BEGIN [A-Z ]+-----.*?(?:-----END [A-Z ]+-----|\z)".into(),
        ),
    ]
    .into_iter()
    .map(|(tag, regex)| (tag, Regex::new(&regex).expect("constant credential regex")))
    .collect()
});
static ASSIGNMENT: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(&format!(
        r#"(?:\\?["'])?([A-Za-z0-9_-]+)(?:\\?["'])?{JS_SPACE}*[:=]{JS_SPACE}*"#
    ))
    .expect("constant assignment regex")
});
static NAME: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(
        r"(?i)(?:apikey|token|secret|password|bearer|authorization|privkey|privatekey|secretkey)$",
    )
    .expect("constant name regex")
});
static BARE_NAME: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"(?i)^(?:api[-_]?key|token|secret|password|bearer|authorization)$")
        .expect("constant bare name regex")
});
static BEARER: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(&format!(
        r"(?i)(?-u:\b)Bearer{JS_SPACE}+[A-Za-z0-9._~+/=-]+"
    ))
    .expect("constant bearer regex")
});
static USERINFO: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"(https?://)([^/@\x09-\x0d \u{00a0}\u{1680}\u{2000}-\u{200a}\u{2028}\u{2029}\u{202f}\u{205f}\u{3000}\u{feff}]+)@").expect("constant URL regex")
});

pub(crate) fn redact_string(input: &str) -> String {
    let mut out = input.to_owned();
    for (tag, regex) in PROVIDERS.iter() {
        out = regex
            .replace_all(&out, format!("[redacted:{tag}]"))
            .into_owned();
    }
    out = redact_assignments(&out);
    out = BEARER.replace_all(&out, TAG).into_owned();
    out = USERINFO.replace_all(&out, "${1}[redacted]@").into_owned();
    redact_environment_lines(&out)
}

fn redact_assignments(input: &str) -> String {
    let mut output = String::new();
    let mut copied = 0;
    let mut cursor = 0;
    while let Some(matched) = ASSIGNMENT.captures_at(input, cursor) {
        let whole = matched.get(0).expect("whole regex match");
        let name = &matched[1];
        if whole.start() > 0
            && input
                .as_bytes()
                .get(whole.start() - 1)
                .is_some_and(|c| c.is_ascii_alphanumeric() || b"_-".contains(c))
        {
            cursor = whole.start()
                + input[whole.start()..]
                    .chars()
                    .next()
                    .expect("nonempty match")
                    .len_utf8();
            continue;
        }
        cursor = whole.end();
        if !NAME.is_match(&name.replace(['-', '_'], "")) {
            continue;
        }
        let (end, quote_size, closed) = credential_value_span(input, whole.end());
        let quote = &input[whole.end()..whole.end() + quote_size];
        let preserve = !BARE_NAME.is_match(name);
        output.push_str(&input[copied..whole.start()]);
        if preserve {
            output.push_str(whole.as_str());
            output.push_str(quote);
        }
        output.push_str(TAG);
        if preserve && closed {
            output.push_str(quote);
        }
        copied = end;
        cursor = end;
    }
    output.push_str(&input[copied..]);
    output
}

fn credential_value_span(input: &str, start: usize) -> (usize, usize, bool) {
    let bytes = input.as_bytes();
    let escaped = bytes.get(start) == Some(&b'\\')
        && bytes.get(start + 1).is_some_and(|c| b"\"'".contains(c));
    let quote = bytes.get(start + usize::from(escaped)).copied();
    if !matches!(quote, Some(b'"' | b'\'')) {
        let mut end = start;
        for scheme in ["basic", "bearer", "token"] {
            let candidate = input[start..].get(..scheme.len());
            if candidate.is_some_and(|value| value.eq_ignore_ascii_case(scheme)) {
                let tail = start + scheme.len();
                let after = scan_while(input, tail, |c| js_whitespace(c) && !line_end(c));
                if after > tail {
                    end = after;
                    break;
                }
            }
        }
        return (scan_while(input, end, |c| !js_whitespace(c)), 0, false);
    }
    let quote_size = if escaped { 2 } else { 1 };
    let mut end = start + quote_size;
    while end < bytes.len() && !input[end..].starts_with(line_end) {
        let mut slashes = 0;
        while bytes.get(end) == Some(&b'\\') {
            slashes += 1;
            end += 1;
        }
        let closes = if escaped {
            slashes % 4 == 1
        } else {
            slashes % 2 == 0
        };
        if bytes.get(end).copied() == quote && closes {
            return (end + 1, quote_size, true);
        }
        if let Some(c) = input[end..].chars().next()
            && !line_end(c)
        {
            end += c.len_utf8();
        }
    }
    (end, quote_size, false)
}

fn redact_environment_lines(input: &str) -> String {
    let mut output = String::new();
    let mut copied = 0;
    let mut start = 0;
    while start < input.len() {
        let content = scan_while(input, start, js_whitespace);
        if content == input.len() {
            break;
        }
        let first = input.as_bytes()[content];
        if first.is_ascii_uppercase() || first == b'_' {
            let key_end = scan_while(input, content, |c| {
                c.is_ascii_uppercase() || c.is_ascii_digit() || c == '_'
            });
            let equals = scan_while(input, key_end, js_whitespace);
            if input.as_bytes().get(equals) == Some(&b'=') {
                let value = scan_while(input, equals + 1, js_whitespace);
                if value < input.len() {
                    let end = scan_while(input, value, |c| !line_end(c));
                    output.push_str(&input[copied..start]);
                    output.push_str(&input[content..key_end]);
                    output.push_str("=[redacted:env-value]");
                    copied = end;
                    start = end + input[end..].chars().next().map(char::len_utf8).unwrap_or(0);
                    continue;
                }
            }
        }
        let end = scan_while(input, content, |c| !line_end(c));
        if end == input.len() {
            break;
        }
        start = end
            + input[end..]
                .chars()
                .next()
                .expect("line terminator")
                .len_utf8();
    }
    output.push_str(&input[copied..]);
    output
}

fn scan_while(input: &str, start: usize, predicate: impl Fn(char) -> bool) -> usize {
    start
        + input[start..]
            .chars()
            .take_while(|c| predicate(*c))
            .map(char::len_utf8)
            .sum::<usize>()
}

fn line_end(c: char) -> bool {
    matches!(c, '\n' | '\r' | '\u{2028}' | '\u{2029}')
}
