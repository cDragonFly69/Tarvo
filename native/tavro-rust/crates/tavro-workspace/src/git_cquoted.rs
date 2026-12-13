/// Decode Git C-quoted paths and lock/prunable reasons, preserving multi-byte UTF-8 octal sequences.
pub fn decode_git_cquoted_path(value: &str) -> String {
    if value.len() < 2 || !value.starts_with('"') || !value.ends_with('"') {
        return value.to_string();
    }

    let inner = &value[1..value.len() - 1];
    let bytes = inner.as_bytes();
    let mut decoded = String::with_capacity(inner.len());
    let mut index = 0;

    while index < bytes.len() {
        let byte = bytes[index];
        if byte != b'\\' {
            // Preserve valid multi-byte UTF-8 characters directly.
            let ch = inner[index..].chars().next().unwrap_or('\u{FFFD}');
            decoded.push(ch);
            index += ch.len_utf8();
            continue;
        }

        index += 1;
        if index >= bytes.len() {
            break;
        }

        match bytes[index] {
            b'a' => {
                decoded.push('\u{0007}');
                index += 1;
            }
            b'b' => {
                decoded.push('\u{0008}');
                index += 1;
            }
            b'f' => {
                decoded.push('\u{000c}');
                index += 1;
            }
            b'n' => {
                decoded.push('\n');
                index += 1;
            }
            b'r' => {
                decoded.push('\r');
                index += 1;
            }
            b't' => {
                decoded.push('\t');
                index += 1;
            }
            b'v' => {
                decoded.push('\u{000b}');
                index += 1;
            }
            b'\\' => {
                decoded.push('\\');
                index += 1;
            }
            b'"' => {
                decoded.push('"');
                index += 1;
            }
            b'0'..=b'7' => {
                let mut octal_bytes = Vec::new();
                while index < bytes.len() && matches!(bytes[index], b'0'..=b'7') {
                    let mut val = 0u8;
                    let mut digits = 0;
                    while index < bytes.len() && digits < 3 && matches!(bytes[index], b'0'..=b'7') {
                        val = (val << 3) | (bytes[index] - b'0');
                        index += 1;
                        digits += 1;
                    }
                    octal_bytes.push(val);
                    if index + 1 < bytes.len()
                        && bytes[index] == b'\\'
                        && matches!(bytes[index + 1], b'0'..=b'7')
                    {
                        index += 1;
                    } else {
                        break;
                    }
                }
                decoded.push_str(&String::from_utf8_lossy(&octal_bytes));
            }
            _ => {
                let ch = inner[index..].chars().next().unwrap_or('\u{FFFD}');
                decoded.push(ch);
                index += ch.len_utf8();
            }
        }
    }

    decoded
}

#[cfg(test)]
mod tests {
    use super::decode_git_cquoted_path;

    #[test]
    fn decodes_unquoted_and_cquoted_utf8_octal_paths() {
        assert_eq!(decode_git_cquoted_path("src/main.ts"), "src/main.ts");
        assert_eq!(
            decode_git_cquoted_path(r#""dir/file\tname\"quote\\slash\n""#),
            "dir/file\tname\"quote\\slash\n"
        );
        assert_eq!(
            decode_git_cquoted_path(r#""\344\270\255\346\226\207.txt""#),
            "中文.txt"
        );
    }
}
