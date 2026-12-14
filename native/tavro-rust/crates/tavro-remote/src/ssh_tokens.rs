//! Single-pass OpenSSH IdentityFile `%x` and `${ENV}` token expansion.
//!
//! Matches `src/main/ssh/config/ssh-identity-file-tokens.ts` and OpenSSH's
//! single-pass rule: replacement text is never rescanned for further tokens,
//! and unset environment variables or unknown tokens leave the raw path intact.

use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;

pub const MAX_IDENTITY_TOKEN_INPUT_BYTES: usize = 64 * 1024;
pub const MAX_IDENTITY_TOKEN_OUTPUT_BYTES: usize = 64 * 1024;

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct IdentityFileTokenContext {
    #[serde(default)]
    pub home: Option<String>,
    #[serde(default)]
    pub username: Option<String>,
    #[serde(default)]
    pub uid: Option<String>,
    #[serde(default)]
    pub hostname: Option<String>,
    #[serde(default)]
    pub short_hostname: Option<String>,
    #[serde(default)]
    pub resolved_hostname: Option<String>,
    #[serde(default)]
    pub resolved_host: Option<String>,
    #[serde(default)]
    pub resolved_port: Option<String>,
    #[serde(default)]
    pub resolved_user: Option<String>,
    #[serde(default)]
    pub env: BTreeMap<String, String>,
}

/// Expands OpenSSH `%x` and `${NAME}` tokens in a single pass.
///
/// Returns the original `value` unchanged if any `${NAME}` is unset/unclosed
/// or any `%x` token is unknown/missing a value.
pub fn expand_identity_file_tokens(
    value: &str,
    ctx: &IdentityFileTokenContext,
) -> Result<String, String> {
    if value.len() > MAX_IDENTITY_TOKEN_INPUT_BYTES {
        return Err(format!(
            "IdentityFile path length {} exceeds limit {MAX_IDENTITY_TOKEN_INPUT_BYTES}",
            value.len()
        ));
    }
    if !value.contains('%') && !value.contains("${") {
        return Ok(value.to_string());
    }

    let bytes = value.as_bytes();
    let mut expanded = String::with_capacity(value.len());
    let mut index = 0usize;

    while index < bytes.len() {
        if bytes[index] == b'$' && index + 1 < bytes.len() && bytes[index + 1] == b'{' {
            let Some(rel_end) = value[index + 2..].find('}') else {
                return Ok(value.to_string());
            };
            let end = index + 2 + rel_end;
            let name = &value[index + 2..end];
            let Some(env_value) = ctx.env.get(name) else {
                return Ok(value.to_string());
            };
            if expanded.len() + env_value.len() > MAX_IDENTITY_TOKEN_OUTPUT_BYTES {
                return Err(format!(
                    "Expanded IdentityFile path exceeded {MAX_IDENTITY_TOKEN_OUTPUT_BYTES} byte limit"
                ));
            }
            expanded.push_str(env_value);
            index = end + 1;
            continue;
        }

        if bytes[index] != b'%' {
            let ch = value[index..].chars().next().unwrap();
            if expanded.len() + ch.len_utf8() > MAX_IDENTITY_TOKEN_OUTPUT_BYTES {
                return Err(format!(
                    "Expanded IdentityFile path exceeded {MAX_IDENTITY_TOKEN_OUTPUT_BYTES} byte limit"
                ));
            }
            expanded.push(ch);
            index += ch.len_utf8();
            continue;
        }

        if index + 1 >= bytes.len() {
            return Ok(value.to_string());
        }
        let token = value[index + 1..].chars().next().unwrap();
        let replacement: Option<&str> = match token {
            '%' => Some("%"),
            'd' => ctx.home.as_deref().filter(|s| !s.is_empty()),
            'u' => ctx.username.as_deref().filter(|s| !s.is_empty()),
            'i' => ctx.uid.as_deref(),
            'l' => ctx.hostname.as_deref(),
            'L' => ctx.short_hostname.as_deref(),
            'h' => ctx.resolved_hostname.as_deref(),
            'n' => ctx.resolved_host.as_deref(),
            'p' => ctx.resolved_port.as_deref(),
            'r' => ctx.resolved_user.as_deref(),
            _ => None,
        };
        let Some(rep) = replacement else {
            return Ok(value.to_string());
        };
        if expanded.len() + rep.len() > MAX_IDENTITY_TOKEN_OUTPUT_BYTES {
            return Err(format!(
                "Expanded IdentityFile path exceeded {MAX_IDENTITY_TOKEN_OUTPUT_BYTES} byte limit"
            ));
        }
        expanded.push_str(rep);
        index += 1 + token.len_utf8();
    }

    Ok(expanded)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sample_ctx() -> IdentityFileTokenContext {
        let mut env = BTreeMap::new();
        env.insert("KEY_DIR".into(), "/secrets/%u".into());
        env.insert("TEAM".into(), "core".into());
        IdentityFileTokenContext {
            home: Some("/home/alice".into()),
            username: Some("alice".into()),
            uid: Some("1001".into()),
            hostname: Some("dev.example.com".into()),
            short_hostname: Some("dev".into()),
            resolved_hostname: Some("10.0.0.5".into()),
            resolved_host: Some("prod".into()),
            resolved_port: Some("2222".into()),
            resolved_user: Some("deploy".into()),
            env,
        }
    }

    #[test]
    fn expands_all_supported_tokens_in_single_pass() {
        let ctx = sample_ctx();
        // Replacement containing `%u` is NOT re-expanded in single pass.
        assert_eq!(
            expand_identity_file_tokens("${KEY_DIR}/%d/%u/%i/%l/%L/%h/%n/%p/%r/%%", &ctx)
                .unwrap(),
            "/secrets/%u//home/alice/alice/1001/dev.example.com/dev/10.0.0.5/prod/2222/deploy/%"
        );
    }

    #[test]
    fn keeps_raw_path_on_unset_env_or_unknown_token() {
        let ctx = sample_ctx();
        assert_eq!(
            expand_identity_file_tokens("${MISSING}/id_ed25519", &ctx).unwrap(),
            "${MISSING}/id_ed25519"
        );
        assert_eq!(
            expand_identity_file_tokens("${UNCLOSED", &ctx).unwrap(),
            "${UNCLOSED"
        );
        assert_eq!(
            expand_identity_file_tokens("%d/%C/id_ed25519", &ctx).unwrap(),
            "%d/%C/id_ed25519"
        );
        assert_eq!(
            expand_identity_file_tokens("/keys/%", &ctx).unwrap(),
            "/keys/%"
        );
    }

    #[test]
    fn rejects_oversized_input_or_output() {
        let mut ctx = sample_ctx();
        ctx.env.insert("BIG".into(), "a".repeat(40_000));
        assert!(expand_identity_file_tokens("${BIG}${BIG}", &ctx).is_err());
        assert!(expand_identity_file_tokens(&"x".repeat(MAX_IDENTITY_TOKEN_INPUT_BYTES + 1), &ctx).is_err());
    }
}
