use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum RelayToolPath {
    Tool {
        scope: RelayScope,
        #[serde(rename = "credentialId")]
        credential_id: String,
    },
    Process {
        scope: RelayScope,
        process: String,
    },
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum RelayScope {
    Bot,
    Host,
}

/// Mirrors `ID_PATTERN = /^[A-Za-z0-9_-]{8,64}$/`.
pub fn is_valid_mcp_server_id(id: &str) -> bool {
    let len = id.len();
    (8..=64).contains(&len)
        && id
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-')
}

/// Mirrors `PATH = /^\/(bot-tools|mcp-servers|mcp-processes)\/([A-Za-z0-9_-]{8,64})\/mcp(?:\?.*)?$/`.
pub fn match_relay_tool_path(path: &str) -> Option<RelayToolPath> {
    let without_query = path.split('?').next()?;
    let rest = without_query.strip_prefix('/')?;
    let (prefix, remainder) = rest.split_once('/')?;
    let (id, suffix) = remainder.split_once('/')?;
    if suffix != "mcp" || !is_valid_mcp_server_id(id) {
        return None;
    }
    match prefix {
        "bot-tools" => Some(RelayToolPath::Tool {
            scope: RelayScope::Bot,
            credential_id: id.to_owned(),
        }),
        "mcp-servers" => Some(RelayToolPath::Tool {
            scope: RelayScope::Host,
            credential_id: id.to_owned(),
        }),
        "mcp-processes" => Some(RelayToolPath::Process {
            scope: RelayScope::Host,
            process: id.to_owned(),
        }),
        _ => None,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn matches_valid_relay_paths_and_rejects_invalid() {
        assert_eq!(
            match_relay_tool_path("/bot-tools/cred_123456/mcp?foo=bar"),
            Some(RelayToolPath::Tool {
                scope: RelayScope::Bot,
                credential_id: "cred_123456".to_string()
            })
        );
        assert_eq!(
            match_relay_tool_path("/mcp-servers/abcdefgh/mcp"),
            Some(RelayToolPath::Tool {
                scope: RelayScope::Host,
                credential_id: "abcdefgh".to_string()
            })
        );
        assert_eq!(
            match_relay_tool_path("/mcp-processes/server-01/mcp"),
            Some(RelayToolPath::Process {
                scope: RelayScope::Host,
                process: "server-01".to_string()
            })
        );
        assert_eq!(match_relay_tool_path("/bot-tools/short/mcp"), None);
        assert_eq!(match_relay_tool_path("/bot-tools/cred_123456/mcp/extra"), None);
        assert_eq!(match_relay_tool_path("/other/cred_123456/mcp"), None);
    }
}
