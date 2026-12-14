//! JavaScript-aligned whitespace and URI component helpers.
//!
//! Rust's `char::is_whitespace` trims U+0085 (NEL), whereas JavaScript's
//! `String.prototype.trim()` and `/\s/` do not (see BUG-006).

/// Returns true iff `ch` matches ECMAScript `WhiteSpace` or `LineTerminator`.
pub fn is_js_whitespace(ch: char) -> bool {
    matches!(
        ch,
        '\u{0009}'
            | '\u{000A}'
            | '\u{000B}'
            | '\u{000C}'
            | '\u{000D}'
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

pub fn js_trim(input: &str) -> &str {
    input.trim_matches(is_js_whitespace)
}

pub fn js_trim_start(input: &str) -> &str {
    input.trim_start_matches(is_js_whitespace)
}

pub fn js_trim_end(input: &str) -> &str {
    input.trim_end_matches(is_js_whitespace)
}

/// ECMAScript `encodeURIComponent` equivalent for valid UTF-8 strings.
pub fn encode_uri_component(input: &str) -> String {
    const HEX: &[u8; 16] = b"0123456789ABCDEF";
    let mut out = String::with_capacity(input.len());
    for byte in input.as_bytes() {
        let is_unescaped = matches!(
            *byte,
            b'A'..=b'Z'
                | b'a'..=b'z'
                | b'0'..=b'9'
                | b'-'
                | b'_'
                | b'.'
                | b'!'
                | b'~'
                | b'*'
                | b'\''
                | b'('
                | b')'
        );
        if is_unescaped {
            out.push(*byte as char);
        } else {
            out.push('%');
            out.push(HEX[(byte >> 4) as usize] as char);
            out.push(HEX[(byte & 0x0F) as usize] as char);
        }
    }
    out
}

/// ECMAScript `decodeURIComponent` equivalent. Returns `None` on malformed `%` escapes or invalid UTF-8.
pub fn decode_uri_component(input: &str) -> Option<String> {
    let bytes = input.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%' {
            if i + 2 >= bytes.len() {
                return None;
            }
            let hi = hex_nibble(bytes[i + 1])?;
            let lo = hex_nibble(bytes[i + 2])?;
            out.push((hi << 4) | lo);
            i += 3;
        } else {
            out.push(bytes[i]);
            i += 1;
        }
    }
    String::from_utf8(out).ok()
}

fn hex_nibble(byte: u8) -> Option<u8> {
    match byte {
        b'0'..=b'9' => Some(byte - b'0'),
        b'a'..=b'f' => Some(byte - b'a' + 10),
        b'A'..=b'F' => Some(byte - b'A' + 10),
        _ => None,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn nel_u0085_is_not_js_whitespace() {
        assert!(!is_js_whitespace('\u{0085}'));
        assert_eq!(js_trim(" \u{0085}abc\u{0085} "), "\u{0085}abc\u{0085}");
        assert_eq!(js_trim("\u{FEFF}\u{00A0}ok\t\r\n"), "ok");
    }

    #[test]
    fn uri_component_round_trip_and_invalid_escapes() {
        assert_eq!(encode_uri_component("wsl:Ubuntu 24.04"), "wsl%3AUbuntu%2024.04");
        assert_eq!(
            decode_uri_component("wsl%3AUbuntu%2024.04").as_deref(),
            Some("wsl:Ubuntu 24.04")
        );
        assert_eq!(decode_uri_component("bad%2"), None);
        assert_eq!(decode_uri_component("bad%ZZ"), None);
        assert_eq!(decode_uri_component("%FF"), None);
    }
}
