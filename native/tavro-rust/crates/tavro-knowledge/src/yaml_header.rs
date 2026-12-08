use std::borrow::Cow;
use std::sync::LazyLock;

use regex::Regex;
use yaml_rust2::scanner::{Scanner, TScalarStyle, TokenType};

use crate::{Result, invalid};

// Adapted from yaml's ISC-licensed core scalar rules; see LICENSE.yaml and SOURCE_PROVENANCE.md.
static CORE_INT: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"^(?:[-+]?[0-9]+|0o[0-7]+|0x[0-9a-fA-F]+)$").expect("constant YAML integer regex")
});
static CORE_FLOAT: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"^(?:[-+]?\.(?:inf|Inf|INF)|\.nan|\.NaN|\.NAN|[-+]?(?:\.[0-9]+|[0-9]+(?:\.[0-9]*)?)[eE][-+]?[0-9]+|[-+]?(?:\.[0-9]+|[0-9]+\.[0-9]*))$")
        .expect("constant YAML float regex")
});
const STRING_TAG: &str = "!<tag:tavro.local,2026:legacy>";

fn core_scalar(kind: &str, value: &str) -> bool {
    match kind {
        "int" => CORE_INT.is_match(value),
        "float" => CORE_FLOAT.is_match(value),
        "bool" => matches!(
            value,
            "true" | "True" | "TRUE" | "false" | "False" | "FALSE"
        ),
        "null" => matches!(value, "" | "~" | "null" | "Null" | "NULL"),
        _ => false,
    }
}

fn scalar_kind(handle: &str, suffix: &str) -> Option<String> {
    let kind = if handle == "!!" {
        suffix
    } else if handle.is_empty() {
        suffix.strip_prefix("tag:yaml.org,2002:")?
    } else {
        return None;
    };
    matches!(kind, "int" | "float" | "bool" | "null").then(|| kind.to_owned())
}

// The legacy YAML core schema treats unknown tagged scalars as strings, including numbers.
pub(crate) fn normalize_yaml_header(header: &str) -> Result<Cow<'_, str>> {
    let offsets: Vec<_> = header
        .char_indices()
        .map(|(offset, _)| offset)
        .chain(std::iter::once(header.len()))
        .collect();
    let lines: Vec<_> = std::iter::once(0)
        .chain(
            header
                .chars()
                .enumerate()
                .filter_map(|(index, c)| matches!(c, '\r' | '\n').then_some(index + 1)),
        )
        .collect();
    let mut scanner = Scanner::new(header.chars());
    let mut edits = Vec::new();
    let mut tag = None;
    for token in scanner.by_ref() {
        // yaml-rust2 counts block-scalar UTF-8 bytes in index(); line/column stays usable afterward.
        let start = || {
            lines
                .get(token.0.line().saturating_sub(1))
                .map(|line| line + token.0.col())
                .filter(|index| *index < offsets.len())
                .ok_or_else(|| invalid("YAML 标记位置超出原文。"))
        };
        match token.1 {
            TokenType::Alias(_) => return Err(invalid("知识卡片 YAML 头不允许别名。")),
            TokenType::Tag(handle, suffix) => {
                let start = start()?;
                tag = Some((start, scalar_kind(&handle, &suffix)));
                if handle == "!" || (handle.is_empty() && suffix == "!") {
                    edits.push((start, None, STRING_TAG.to_owned()));
                }
            }
            TokenType::Anchor(_) => {}
            TokenType::Scalar(style, value) => {
                let start = start()?;
                let tagged = tag.take();
                let kind = tagged.as_ref().and_then(|(_, kind)| kind.as_deref());
                if let Some((tag_start, Some(kind))) = &tagged {
                    if !core_scalar(kind, &value) {
                        edits.push((*tag_start, None, STRING_TAG.to_owned()));
                        continue;
                    }
                } else if tagged.is_none()
                    && style == TScalarStyle::Plain
                    && !["int", "float", "bool", "null"]
                        .iter()
                        .any(|kind| core_scalar(kind, &value))
                {
                    edits.push((start, Some(0), "!!str ".to_owned()));
                    continue;
                }
                let digits = value.trim_start_matches(['+', '-']);
                if (kind == Some("int") || (tagged.is_none() && style == TScalarStyle::Plain))
                    && matches!(
                        style,
                        TScalarStyle::Plain
                            | TScalarStyle::SingleQuoted
                            | TScalarStyle::DoubleQuoted
                    )
                    && digits.len() > 1
                    && digits.starts_with('0')
                    && digits.bytes().all(|byte| byte.is_ascii_digit())
                {
                    let number = digits.trim_start_matches('0');
                    let sign = if value.starts_with('-') { "-" } else { "" };
                    edits.push((
                        start,
                        Some(scalar_length(&header[offsets[start]..], style, &value)),
                        format!("{sign}{}", if number.is_empty() { "0" } else { number }),
                    ));
                }
            }
            _ => tag = None,
        }
    }
    if let Some(error) = scanner.get_error() {
        return Err(invalid(format!("YAML 数据无效：{error}")));
    }
    if edits.is_empty() {
        return Ok(Cow::Borrowed(header));
    }
    let mut normalized = String::with_capacity(header.len());
    let mut cursor = 0;
    for (start, length, replacement) in edits {
        let byte_start = offsets[start];
        let end = if let Some(length) = length {
            offsets[start + length]
        } else {
            let tag = &header[byte_start..];
            byte_start
                + if tag.starts_with("!<") {
                    tag.find('>').ok_or_else(|| invalid("YAML 标签未结束。"))? + 1
                } else {
                    tag.find(|c: char| c.is_whitespace() || "[],{}".contains(c))
                        .unwrap_or(tag.len())
                }
        };
        normalized.push_str(&header[cursor..byte_start]);
        normalized.push_str(&replacement);
        cursor = end;
    }
    normalized.push_str(&header[cursor..]);
    Ok(Cow::Owned(normalized))
}

fn scalar_length(raw: &str, style: TScalarStyle, value: &str) -> usize {
    if style == TScalarStyle::Plain {
        return value.chars().count();
    }
    let quote = if style == TScalarStyle::SingleQuoted {
        '\''
    } else {
        '"'
    };
    let mut chars = raw.chars().skip(1).peekable();
    let mut length = 1;
    while let Some(c) = chars.next() {
        length += 1;
        if c == '\\' && quote == '"' {
            if chars.next().is_some() {
                length += 1;
            }
        } else if c == quote {
            if quote == '\'' && chars.peek() == Some(&quote) {
                chars.next();
                length += 1;
            } else {
                break;
            }
        }
    }
    length
}
