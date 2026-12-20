use std::borrow::Cow;
use std::collections::{BTreeMap, HashSet};
use std::sync::LazyLock;

use regex::Regex;
use yaml_rust2::scanner::{Scanner, TScalarStyle, TokenType};

use crate::yaml_json_tags::json_tag_value;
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
    matches!(
        kind,
        "int" | "float" | "bool" | "null" | "timestamp" | "binary"
    )
    .then(|| kind.to_owned())
}

fn is_unsupported_yaml_extension_tag(handle: &str, suffix: &str) -> bool {
    let kind = if handle == "!!" {
        Some(suffix)
    } else if handle.is_empty() {
        suffix.strip_prefix("tag:yaml.org,2002:")
    } else {
        None
    };
    matches!(kind, Some("set" | "omap" | "pairs"))
}

fn parse_huge_int_as_yaml_float(value: &str) -> Option<String> {
    for (prefix, radix_bits) in [("0x", 4), ("0o", 3)] {
        let Some(digits) = value.strip_prefix(prefix) else {
            continue;
        };
        if u64::from_str_radix(digits, 1 << radix_bits).is_ok() {
            return None;
        }
        let number = round_radix_integer(digits, radix_bits);
        return Some(if number.is_finite() {
            format!("{number:e}")
        } else {
            ".inf".to_owned()
        });
    }
    let digits = value.trim_start_matches(['+', '-']);
    let trimmed = digits.trim_start_matches('0');
    let normalized = if trimmed.is_empty() {
        "0".to_owned()
    } else if value.starts_with('-') {
        format!("-{trimmed}")
    } else {
        trimmed.to_owned()
    };
    if normalized.parse::<i64>().is_ok() || normalized.parse::<u64>().is_ok() {
        return None;
    }
    let number: f64 = normalized.parse().unwrap_or(f64::INFINITY);
    Some(if number.is_finite() {
        format!("{number:e}")
    } else if value.starts_with('-') {
        "-.inf".to_owned()
    } else {
        ".inf".to_owned()
    })
}

fn round_radix_integer(digits: &str, radix_bits: u32) -> f64 {
    let mut bits = digits
        .chars()
        .flat_map(|digit| {
            let digit = digit
                .to_digit(1 << radix_bits)
                .expect("validated YAML integer");
            (0..radix_bits).rev().map(move |shift| (digit >> shift) & 1)
        })
        .skip_while(|bit| *bit == 0);
    let mut significand = 0_u64;
    for bit in bits.by_ref().take(f64::MANTISSA_DIGITS as usize) {
        significand = (significand << 1) | u64::from(bit);
    }
    let Some(guard) = bits.next() else {
        return significand as f64;
    };
    let mut exponent = 1;
    let mut sticky = false;
    for bit in bits {
        exponent += 1;
        sticky |= bit != 0;
        if exponent > f64::MAX_EXP - f64::MANTISSA_DIGITS as i32 {
            return f64::INFINITY;
        }
    }
    // Round only once; lower digits must still break ties after the significand is full.
    if guard != 0 && (sticky || significand & 1 != 0) {
        significand += 1;
    }
    significand as f64 * 2_f64.powi(exponent)
}

pub(crate) struct NormalizedHeader<'a> {
    pub source: Cow<'a, str>,
    pub json_scalars: BTreeMap<String, serde_json::Value>,
}

// The legacy YAML core schema treats unknown tagged scalars as strings, including numbers.
pub(crate) fn normalize_yaml_header(header: &str) -> Result<NormalizedHeader<'_>> {
    let header_chars: Vec<char> = header.chars().collect();
    let offsets: Vec<_> = header
        .char_indices()
        .map(|(offset, _)| offset)
        .chain(std::iter::once(header.len()))
        .collect();
    let lines: Vec<_> = std::iter::once(0)
        .chain(
            header_chars
                .iter()
                .enumerate()
                .filter_map(|(index, c)| matches!(c, '\r' | '\n').then_some(index + 1)),
        )
        .collect();
    let mut scanner = Scanner::new(header.chars());
    let tokens: Vec<_> = scanner.by_ref().collect();
    if let Some(error) = scanner.get_error() {
        return Err(invalid(format!("YAML 数据无效：{error}")));
    }
    let occupied: HashSet<usize> = tokens
        .iter()
        .filter_map(|token| {
            let TokenType::Tag(_, suffix) = &token.1 else {
                return None;
            };
            suffix
                .trim_start_matches('!')
                .strip_prefix("tavro-json-value-")?
                .split('-')
                .next()?
                .parse()
                .ok()
        })
        .collect();
    let namespace = (0..=occupied.len())
        .find(|index| !occupied.contains(index))
        .expect("one more namespace than occupied tags");
    let json_tag = format!("tavro-json-value-{namespace}");
    let mut edits = Vec::new();
    let mut tag = None;
    let mut json_scalars = BTreeMap::new();
    for (token_index, token) in tokens.iter().enumerate() {
        // yaml-rust2 counts block-scalar UTF-8 bytes in index(); line/column stays usable afterward.
        let start = || {
            lines
                .get(token.0.line().saturating_sub(1))
                .map(|line| line + token.0.col())
                .filter(|index| *index < offsets.len())
                .ok_or_else(|| invalid("YAML 标记位置超出原文。"))
        };
        match &token.1 {
            TokenType::Alias(_) => return Err(invalid("知识卡片 YAML 头不允许别名。")),
            TokenType::Tag(handle, suffix) => {
                if is_unsupported_yaml_extension_tag(handle, suffix) {
                    return Err(invalid(
                        "知识卡片 YAML 头不支持集合扩展标签（!!set/!!omap/!!pairs）。",
                    ));
                }
                let start = start()?;
                tag = Some((start, scalar_kind(handle, suffix)));
                if handle == "!" || (handle.is_empty() && suffix == "!") {
                    edits.push((start, None, STRING_TAG.to_owned()));
                }
            }
            TokenType::Anchor(_) => {}
            TokenType::Scalar(style, value) => {
                let style = *style;
                let start = start()?;
                let tagged = tag.take();
                let kind = tagged.as_ref().and_then(|(_, kind)| kind.as_deref());
                if let Some((tag_start, Some(kind))) = &tagged {
                    if !matches!(kind.as_str(), "timestamp" | "binary") && !core_scalar(kind, value)
                    {
                        edits.push((*tag_start, None, STRING_TAG.to_owned()));
                        continue;
                    }
                } else if tagged.is_none()
                    && style == TScalarStyle::Plain
                    && !["int", "float", "bool", "null"]
                        .iter()
                        .any(|kind| core_scalar(kind, value))
                {
                    edits.push((start, Some(0), "!!str ".to_owned()));
                    continue;
                }
                let scalar_len = || match style {
                    TScalarStyle::Plain => value.chars().count(),
                    TScalarStyle::SingleQuoted | TScalarStyle::DoubleQuoted => {
                        scalar_length(&header[offsets[start]..], style, value)
                    }
                    TScalarStyle::Literal | TScalarStyle::Folded => {
                        block_scalar_length(&header_chars, &lines, &tokens, token_index, start)
                    }
                };
                match kind {
                    Some(kind @ ("timestamp" | "binary")) => {
                        let replacement = format!("!{json_tag}-{}", json_scalars.len());
                        json_scalars.insert(replacement.clone(), json_tag_value(kind, value)?);
                        let tag_start = tagged.as_ref().expect("explicit JSON scalar tag").0;
                        edits.push((tag_start, None, replacement));
                        let length = if style == TScalarStyle::Plain {
                            plain_scalar_length(&header_chars, &lines, &tokens, token_index, start)
                        } else {
                            scalar_len()
                        };
                        edits.push((start, Some(length), serde_json::to_string(value)?));
                    }
                    Some("null") if style != TScalarStyle::Plain => {
                        edits.push((start, Some(scalar_len()), "null".to_owned()));
                    }
                    Some("bool") if style != TScalarStyle::Plain => {
                        edits.push((start, Some(scalar_len()), value.to_ascii_lowercase()));
                    }
                    Some("float") => {
                        if let Some(overflow) = normalize_overflowing_float(value) {
                            edits.push((start, Some(scalar_len()), overflow));
                        } else if style != TScalarStyle::Plain {
                            edits.push((start, Some(scalar_len()), value.clone()));
                        }
                    }
                    Some("int") => {
                        if let Some(float_repr) = parse_huge_int_as_yaml_float(value) {
                            if let Some((tag_start, _)) = &tagged {
                                edits.push((*tag_start, None, "!!float".to_owned()));
                            }
                            edits.push((start, Some(scalar_len()), float_repr));
                        } else if let Some(normalized_int) = normalize_decimal_leading_zero(value) {
                            edits.push((start, Some(scalar_len()), normalized_int));
                        } else if style != TScalarStyle::Plain {
                            edits.push((start, Some(scalar_len()), value.clone()));
                        }
                    }
                    None if tagged.is_none()
                        && style == TScalarStyle::Plain
                        && core_scalar("int", value) =>
                    {
                        if let Some(float_repr) = parse_huge_int_as_yaml_float(value) {
                            edits.push((start, Some(scalar_len()), float_repr));
                        } else if let Some(normalized_int) = normalize_decimal_leading_zero(value) {
                            edits.push((start, Some(scalar_len()), normalized_int));
                        }
                    }
                    None if tagged.is_none()
                        && style == TScalarStyle::Plain
                        && core_scalar("float", value) =>
                    {
                        if let Some(overflow) = normalize_overflowing_float(value) {
                            edits.push((start, Some(scalar_len()), overflow));
                        }
                    }
                    _ => {}
                }
            }
            _ => {
                if let Some((tag_start, Some(kind))) = tag.take()
                    && matches!(kind.as_str(), "timestamp" | "binary")
                {
                    let collection = matches!(
                        token.1,
                        TokenType::FlowMappingStart
                            | TokenType::FlowSequenceStart
                            | TokenType::BlockMappingStart
                            | TokenType::BlockSequenceStart
                    );
                    let replacement = if collection {
                        STRING_TAG.to_owned()
                    } else {
                        let replacement = format!("!{json_tag}-{}", json_scalars.len());
                        json_scalars.insert(replacement.clone(), json_tag_value(&kind, "")?);
                        replacement
                    };
                    edits.push((tag_start, None, replacement));
                }
            }
        }
    }
    if edits.is_empty() {
        return Ok(NormalizedHeader {
            source: Cow::Borrowed(header),
            json_scalars,
        });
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
    Ok(NormalizedHeader {
        source: Cow::Owned(normalized),
        json_scalars,
    })
}

fn normalize_overflowing_float(value: &str) -> Option<String> {
    let lower = value.to_ascii_lowercase();
    if lower.contains("inf") || lower.contains("nan") {
        return None;
    }
    let parsed: f64 = value.parse().ok()?;
    if parsed.is_infinite() {
        return Some(if value.starts_with('-') {
            "-.inf".to_owned()
        } else {
            ".inf".to_owned()
        });
    }
    None
}

fn normalize_decimal_leading_zero(value: &str) -> Option<String> {
    let digits = value.trim_start_matches(['+', '-']);
    if digits.len() > 1
        && digits.starts_with('0')
        && digits.bytes().all(|byte| byte.is_ascii_digit())
    {
        let number = digits.trim_start_matches('0');
        let sign = if value.starts_with('-') { "-" } else { "" };
        return Some(format!(
            "{sign}{}",
            if number.is_empty() { "0" } else { number }
        ));
    }
    None
}

fn block_scalar_length(
    header_chars: &[char],
    lines: &[usize],
    tokens: &[yaml_rust2::scanner::Token],
    token_index: usize,
    start: usize,
) -> usize {
    let mut end = match tokens.get(token_index + 1) {
        Some(next) if !matches!(next.1, TokenType::StreamEnd) => lines
            .get(next.0.line().saturating_sub(1))
            .copied()
            .unwrap_or(header_chars.len()),
        _ => header_chars.len(),
    };
    if end > start && header_chars.get(end - 1) == Some(&'\n') {
        end -= 1;
    }
    end.saturating_sub(start)
}

fn plain_scalar_length(
    header_chars: &[char],
    lines: &[usize],
    tokens: &[yaml_rust2::scanner::Token],
    token_index: usize,
    start: usize,
) -> usize {
    let mut end = tokens
        .get(token_index + 1)
        .and_then(|next| {
            lines
                .get(next.0.line().saturating_sub(1))
                .map(|line| line + next.0.col())
        })
        .unwrap_or(header_chars.len())
        .min(header_chars.len());
    while end > start && header_chars[end - 1].is_whitespace() {
        end -= 1;
    }
    end.saturating_sub(start)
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
