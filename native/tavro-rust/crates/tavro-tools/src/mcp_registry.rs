use serde::{Deserialize, Serialize};
use serde_json::{Map, Value, json};
use std::collections::{HashMap, HashSet};
use std::sync::atomic::{AtomicU64, Ordering};
use thiserror::Error;

/// Bounded ceiling on host MCP server entries (BUG-001).
pub const MAX_MCP_HOST_ENTRIES: usize = 2048;

#[derive(Debug, Error)]
pub enum McpRegistryError {
    #[error("{0}")]
    Invalid(String),
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct McpAgentFiles {
    pub grok: bool,
    pub cursor: bool,
    pub droid: bool,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RawBotToolEntry {
    pub server: Value,
    #[serde(default)]
    pub extras: Map<String, Value>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HostEntry {
    pub id: String,
    pub server: Value,
    #[serde(default)]
    pub extras: Map<String, Value>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NormalizedMcpHostList {
    pub entries: Vec<HostEntry>,
    pub assigned: bool,
    pub agent_files: McpAgentFiles,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PluginMark {
    pub key: String,
    pub server: String,
    pub name: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub unsorted: Option<bool>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PluginMcpServer {
    pub plugin_key: String,
    pub plugin_name: String,
    pub server: Value,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SortedPluginServer {
    pub server: Value,
    #[serde(default)]
    pub unsorted: bool,
    #[serde(default)]
    pub sign_in_credential_ids: Vec<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SelectedCredentialRef {
    pub item_key: String,
    pub credential_id: String,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PluginMcpSyncPlan {
    pub next_entries: Vec<HostEntry>,
    pub changed: bool,
    pub settled: bool,
    pub selected_credentials: Vec<SelectedCredentialRef>,
}

/// Validates a host entry id against `/^[A-Za-z0-9_-]{8,64}$/`.
pub fn is_valid_host_entry_id(id: &str) -> bool {
    let len = id.len();
    (8..=64).contains(&len)
        && id
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-')
}

/// Generates an RFC 4122 UUID v4 string without external dependencies.
pub fn generate_uuid_v4() -> String {
    let mut bytes = [0u8; 16];
    let filled = fill_os_random(&mut bytes);
    if !filled {
        fill_fallback_random(&mut bytes);
    }
    bytes[6] = (bytes[6] & 0x0f) | 0x40;
    bytes[8] = (bytes[8] & 0x3f) | 0x80;
    format!(
        "{:02x}{:02x}{:02x}{:02x}-{:02x}{:02x}-{:02x}{:02x}-{:02x}{:02x}-{:02x}{:02x}{:02x}{:02x}{:02x}{:02x}",
        bytes[0],
        bytes[1],
        bytes[2],
        bytes[3],
        bytes[4],
        bytes[5],
        bytes[6],
        bytes[7],
        bytes[8],
        bytes[9],
        bytes[10],
        bytes[11],
        bytes[12],
        bytes[13],
        bytes[14],
        bytes[15]
    )
}

#[cfg(unix)]
fn fill_os_random(out: &mut [u8; 16]) -> bool {
    use std::fs::File;
    use std::io::Read;
    let Ok(mut f) = File::open("/dev/urandom") else {
        return false;
    };
    f.read_exact(out).is_ok()
}

#[cfg(not(unix))]
fn fill_os_random(_out: &mut [u8; 16]) -> bool {
    false
}

fn fill_fallback_random(out: &mut [u8; 16]) {
    use std::collections::hash_map::RandomState;
    use std::hash::{BuildHasher, Hasher};
    use std::time::{SystemTime, UNIX_EPOCH};

    static COUNTER: AtomicU64 = AtomicU64::new(1);
    let seq = COUNTER.fetch_add(1, Ordering::Relaxed);
    let nanos = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(0u128, |d| d.as_nanos());

    let mut h1 = RandomState::new().build_hasher();
    h1.write_u64(seq);
    h1.write_u128(nanos);
    let a = h1.finish().to_le_bytes();

    let mut h2 = RandomState::new().build_hasher();
    h2.write_u64(seq.wrapping_mul(0x9E37_79B9_7F4A_7C15));
    h2.write_u128(nanos ^ 0xA5A5_A5A5_A5A5_A5A5);
    let b = h2.finish().to_le_bytes();

    out[..8].copy_from_slice(&a);
    out[8..].copy_from_slice(&b);
}

/// Extracts `agentFiles` consent flags `{ grok, cursor, droid }` from the top-level file object.
pub fn normalize_mcp_agent_files(file: &Value) -> McpAgentFiles {
    let stored = file.get("agentFiles").and_then(Value::as_object);
    let allowed = |key: &str| {
        stored
            .and_then(|obj| obj.get(key))
            .and_then(Value::as_bool)
            .unwrap_or(false)
    };
    McpAgentFiles {
        grok: allowed("grok"),
        cursor: allowed("cursor"),
        droid: allowed("droid"),
    }
}

/// Normalizes a host's MCP server entries: validates and deduplicates IDs, assigning fresh
/// UUIDs to missing/invalid/duplicate entries, and extracts `agentFiles`.
pub fn normalize_mcp_host_list(
    entries: &[RawBotToolEntry],
    file: &Value,
) -> Result<NormalizedMcpHostList, McpRegistryError> {
    if entries.len() > MAX_MCP_HOST_ENTRIES {
        return Err(McpRegistryError::Invalid(format!(
            "MCP host entry count {} exceeds limit {MAX_MCP_HOST_ENTRIES}",
            entries.len()
        )));
    }
    let mut seen: HashSet<String> = HashSet::with_capacity(entries.len());
    let mut assigned = false;
    let mut out = Vec::with_capacity(entries.len());

    for entry in entries {
        let existing_id = entry.extras.get("id").and_then(Value::as_str);
        if let Some(id) = existing_id
            && is_valid_host_entry_id(id)
            && seen.insert(id.to_string())
        {
            out.push(HostEntry {
                id: id.to_string(),
                server: entry.server.clone(),
                extras: entry.extras.clone(),
            });
            continue;
        }
        assigned = true;
        let mut fresh = generate_uuid_v4();
        while !seen.insert(fresh.clone()) {
            fresh = generate_uuid_v4();
        }
        let mut extras = entry.extras.clone();
        extras.insert("id".to_string(), Value::String(fresh.clone()));
        out.push(HostEntry {
            id: fresh,
            server: entry.server.clone(),
            extras,
        });
    }

    Ok(NormalizedMcpHostList {
        entries: out,
        assigned,
        agent_files: normalize_mcp_agent_files(file),
    })
}

/// Parses `extras.plugin` strictly matching Zod `PluginMarkSchema`.
pub fn plugin_mark_of(extras: &Map<String, Value>) -> Option<PluginMark> {
    let obj = extras.get("plugin")?.as_object()?;
    let key = obj.get("key")?.as_str()?.to_string();
    let server = obj.get("server")?.as_str()?.to_string();
    let name = obj.get("name")?.as_str()?.to_string();
    let unsorted = match obj.get("unsorted") {
        None => None,
        Some(Value::Bool(true)) => Some(true),
        Some(_) => return None,
    };
    Some(PluginMark {
        key,
        server,
        name,
        unsorted,
    })
}

fn plugin_mark_to_value(mark: &PluginMark) -> Value {
    let mut obj = Map::new();
    obj.insert("key".to_string(), Value::String(mark.key.clone()));
    obj.insert("server".to_string(), Value::String(mark.server.clone()));
    obj.insert("name".to_string(), Value::String(mark.name.clone()));
    if mark.unsorted == Some(true) {
        obj.insert("unsorted".to_string(), Value::Bool(true));
    }
    Value::Object(obj)
}

pub fn plugin_item_key(plugin_key: &str, server_name: &str) -> String {
    serde_json::to_string(&(plugin_key, server_name)).unwrap_or_default()
}

fn entry_mark_key(entry: &HostEntry) -> Option<String> {
    let mark = plugin_mark_of(&entry.extras)?;
    Some(plugin_item_key(&mark.key, &mark.server))
}

fn server_name_of(server: &Value) -> &str {
    server
        .as_object()
        .and_then(|o| o.get("name"))
        .and_then(Value::as_str)
        .unwrap_or("")
}

fn is_url_server(server: &Value) -> bool {
    server
        .as_object()
        .is_some_and(|o| o.contains_key("url"))
}

fn server_definition_value(server: &Value) -> Value {
    let Some(obj) = server.as_object() else {
        return Value::Null;
    };
    if let Some(url) = obj.get("url") {
        json!({ "url": url })
    } else {
        json!({
            "command": obj.get("command").cloned().unwrap_or(Value::Null),
            "args": obj.get("args").cloned().unwrap_or(Value::Null),
            "env": obj.get("env").cloned().unwrap_or_else(|| Value::Object(Map::new())),
        })
    }
}

/// Returns `name`, or the first `name-2`, `name-3`... not in `taken` (max 64 chars).
pub fn free_bot_tool_name(name: &str, taken: &HashSet<String>) -> String {
    if !taken.contains(name) {
        return name.to_string();
    }
    let mut n: u64 = 2;
    loop {
        let suffix = format!("-{n}");
        let max_prefix_len = 64usize.saturating_sub(suffix.len());
        let prefix: String = name.chars().take(max_prefix_len).collect();
        let candidate = format!("{prefix}{suffix}");
        if !taken.contains(&candidate) {
            return candidate;
        }
        n += 1;
    }
}

/// Identifies declared plugin MCP servers that require network sign-in sorting.
pub fn find_plugin_mcp_servers_needing_sort(
    current_entries: &[HostEntry],
    declared: &[PluginMcpServer],
) -> Vec<String> {
    let mut by_key: HashMap<String, &HostEntry> = HashMap::new();
    for entry in current_entries {
        if let Some(key) = entry_mark_key(entry) {
            by_key.insert(key, entry);
        }
    }
    let mut keys = Vec::new();
    for item in declared {
        if !is_url_server(&item.server) {
            continue;
        }
        let key = plugin_item_key(&item.plugin_key, server_name_of(&item.server));
        let current = by_key.get(&key).copied();
        let needs = match current {
            None => true,
            Some(cur) => {
                server_definition_value(&cur.server) != server_definition_value(&item.server)
                    || plugin_mark_of(&cur.extras).and_then(|m| m.unsorted) == Some(true)
            }
        };
        if needs {
            keys.push(key);
        }
    }
    keys
}

struct SettledServer {
    server: Value,
    unsorted: bool,
    sign_in_credential_ids: Vec<String>,
}

fn settle_server(
    item: &PluginMcpServer,
    current: Option<&HostEntry>,
    sorted: Option<&SortedPluginServer>,
) -> SettledServer {
    let same = current
        .is_some_and(|c| server_definition_value(&c.server) == server_definition_value(&item.server));
    let was_unsorted = current
        .and_then(|c| plugin_mark_of(&c.extras))
        .and_then(|m| m.unsorted)
        == Some(true);
    if same && !was_unsorted {
        return SettledServer {
            server: current.unwrap().server.clone(),
            unsorted: false,
            sign_in_credential_ids: Vec::new(),
        };
    }
    if let Some(s) = sorted
        && server_definition_value(&s.server) == server_definition_value(&item.server)
    {
        return SettledServer {
            server: s.server.clone(),
            unsorted: s.unsorted,
            sign_in_credential_ids: s.sign_in_credential_ids.clone(),
        };
    }
    if same {
        return SettledServer {
            server: current.unwrap().server.clone(),
            unsorted: true,
            sign_in_credential_ids: Vec::new(),
        };
    }
    SettledServer {
        server: item.server.clone(),
        unsorted: is_url_server(&item.server),
        sign_in_credential_ids: Vec::new(),
    }
}

fn with_server_name(server: &Value, name: &str) -> Value {
    let mut cloned = server.clone();
    if let Some(obj) = cloned.as_object_mut() {
        obj.insert("name".to_string(), Value::String(name.to_string()));
    }
    cloned
}

/// Computes the next host MCP server entries, diff status, settlement flag, and selected credentials
/// for `syncPluginMcpServers`.
pub fn plan_plugin_mcp_sync(
    current_entries: &[HostEntry],
    declared: &[PluginMcpServer],
    held: &[String],
    sorted: &HashMap<String, SortedPluginServer>,
) -> Result<PluginMcpSyncPlan, McpRegistryError> {
    if current_entries.len().saturating_add(declared.len()) > MAX_MCP_HOST_ENTRIES {
        return Err(McpRegistryError::Invalid(format!(
            "MCP sync total entries exceed limit {MAX_MCP_HOST_ENTRIES}"
        )));
    }
    let held_set: HashSet<&str> = held.iter().map(String::as_str).collect();
    let mut wanted: HashMap<String, &PluginMcpServer> = HashMap::with_capacity(declared.len());
    for item in declared {
        let key = plugin_item_key(&item.plugin_key, server_name_of(&item.server));
        wanted.insert(key, item);
    }

    let mut present: HashSet<String> = HashSet::new();
    let mut selected_credentials: Vec<SelectedCredentialRef> = Vec::new();

    let mut build_entry_parts =
        |item: &PluginMcpServer, name: &str, current: Option<&HostEntry>| -> (Value, PluginMark) {
            let key = plugin_item_key(&item.plugin_key, server_name_of(&item.server));
            let settled = settle_server(item, current, sorted.get(&key));
            if is_url_server(&settled.server)
                && let Some(cred) = settled
                    .server
                    .as_object()
                    .and_then(|o| o.get("credential"))
                    .and_then(Value::as_str)
            {
                for cid in &settled.sign_in_credential_ids {
                    if cid == cred {
                        selected_credentials.push(SelectedCredentialRef {
                            item_key: key.clone(),
                            credential_id: cid.clone(),
                        });
                    }
                }
            }
            let plugin = PluginMark {
                key: item.plugin_key.clone(),
                server: server_name_of(&item.server).to_string(),
                name: item.plugin_name.clone(),
                unsorted: if settled.unsorted { Some(true) } else { None },
            };
            (with_server_name(&settled.server, name), plugin)
        };

    let mut kept: Vec<HostEntry> = Vec::with_capacity(current_entries.len());
    for entry in current_entries {
        let Some(mark) = plugin_mark_of(&entry.extras) else {
            kept.push(entry.clone());
            continue;
        };
        if held_set.contains(mark.key.as_str()) {
            kept.push(entry.clone());
            continue;
        }
        let key = plugin_item_key(&mark.key, &mark.server);
        let Some(item) = wanted.get(&key).copied() else {
            continue;
        };
        if !present.insert(key) {
            continue;
        }
        let existing_name = server_name_of(&entry.server).to_string();
        let (server, plugin) = build_entry_parts(item, &existing_name, Some(entry));
        let mut extras = entry.extras.clone();
        if is_url_server(&server) {
            extras.remove("sharedProcess");
        }
        extras.insert("plugin".to_string(), plugin_mark_to_value(&plugin));
        kept.push(HostEntry {
            id: entry.id.clone(),
            server,
            extras,
        });
    }

    let mut taken: HashSet<String> = kept
        .iter()
        .map(|entry| server_name_of(&entry.server).to_string())
        .collect();

    let mut added: Vec<HostEntry> = Vec::new();
    for item in declared {
        let key = plugin_item_key(&item.plugin_key, server_name_of(&item.server));
        if present.contains(&key) {
            continue;
        }
        let name = free_bot_tool_name(server_name_of(&item.server), &taken);
        taken.insert(name.clone());
        let id = generate_uuid_v4();
        let (server, plugin) = build_entry_parts(item, &name, None);
        let mut extras = Map::new();
        extras.insert("id".to_string(), Value::String(id.clone()));
        extras.insert("plugin".to_string(), plugin_mark_to_value(&plugin));
        added.push(HostEntry { id, server, extras });
    }

    let mut next_entries = kept;
    next_entries.extend(added);

    let settled = next_entries.iter().all(|entry| {
        let Some(mark) = plugin_mark_of(&entry.extras) else {
            return true;
        };
        mark.unsorted != Some(true) || held_set.contains(mark.key.as_str())
    });

    let changed = !same_entries(current_entries, &next_entries);

    Ok(PluginMcpSyncPlan {
        next_entries,
        changed,
        settled,
        selected_credentials,
    })
}

fn same_entries(a: &[HostEntry], b: &[HostEntry]) -> bool {
    a.len() == b.len()
        && a.iter()
            .zip(b.iter())
            .all(|(x, y)| x.server == y.server && x.extras == y.extras)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn normalize_host_list_assigns_unique_ids_and_reads_agent_files() {
        let raw = vec![
            RawBotToolEntry {
                server: json!({"name": "a", "command": "echo", "args": []}),
                extras: Map::from_iter([("id".to_string(), json!("valid_id_01"))]),
            },
            RawBotToolEntry {
                server: json!({"name": "b", "command": "echo", "args": []}),
                // duplicate id must be replaced
                extras: Map::from_iter([("id".to_string(), json!("valid_id_01"))]),
            },
            RawBotToolEntry {
                server: json!({"name": "c", "command": "echo", "args": []}),
                extras: Map::new(),
            },
        ];
        let file = json!({ "agentFiles": { "cursor": true, "grok": "yes" } });
        let normalized = normalize_mcp_host_list(&raw, &file).unwrap();
        assert!(normalized.assigned);
        assert_eq!(normalized.entries[0].id, "valid_id_01");
        assert_ne!(normalized.entries[1].id, "valid_id_01");
        assert!(is_valid_host_entry_id(&normalized.entries[1].id));
        assert!(is_valid_host_entry_id(&normalized.entries[2].id));
        assert_ne!(normalized.entries[1].id, normalized.entries[2].id);
        assert_eq!(
            normalized.agent_files,
            McpAgentFiles {
                grok: false,
                cursor: true,
                droid: false
            }
        );
    }

    #[test]
    fn sync_plan_resolves_name_collisions_preserves_switches_and_respects_held() {
        let user_entry = HostEntry {
            id: "user_entry_1".to_string(),
            server: json!({"name": "acme", "command": "acme-mcp", "args": []}),
            extras: Map::from_iter([("id".to_string(), json!("user_entry_1"))]),
        };
        let declared_v1 = vec![PluginMcpServer {
            plugin_key: "acme.toolkit".to_string(),
            plugin_name: "Acme Toolkit".to_string(),
            server: json!({"name": "acme", "command": "npx", "args": ["-y", "acme@1"]}),
        }];

        // Step 1: initial add collides with user's "acme" -> becomes "acme-2"
        let plan1 = plan_plugin_mcp_sync(
            std::slice::from_ref(&user_entry),
            &declared_v1,
            &[],
            &HashMap::new(),
        )
        .unwrap();
        assert!(plan1.changed);
        assert!(plan1.settled);
        assert_eq!(plan1.next_entries.len(), 2);
        assert_eq!(server_name_of(&plan1.next_entries[1].server), "acme-2");

        // Add user switch on the plugin entry
        let mut with_switch = plan1.next_entries.clone();
        with_switch[1]
            .extras
            .insert("agentsOff".to_string(), json!(["codex"]));

        // Step 2: unchanged sync -> changed == false
        let plan2 =
            plan_plugin_mcp_sync(&with_switch, &declared_v1, &[], &HashMap::new()).unwrap();
        assert!(!plan2.changed);
        assert!(plan2.settled);

        // Step 3: plugin updates args -> keeps id, name "acme-2", and agentsOff switch
        let declared_v2 = vec![PluginMcpServer {
            plugin_key: "acme.toolkit".to_string(),
            plugin_name: "Acme Toolkit".to_string(),
            server: json!({"name": "acme", "command": "npx", "args": ["-y", "acme@2"]}),
        }];
        let plan3 =
            plan_plugin_mcp_sync(&with_switch, &declared_v2, &[], &HashMap::new()).unwrap();
        assert!(plan3.changed);
        assert_eq!(plan3.next_entries[1].id, with_switch[1].id);
        assert_eq!(server_name_of(&plan3.next_entries[1].server), "acme-2");
        assert_eq!(
            plan3.next_entries[1].extras.get("agentsOff"),
            Some(&json!(["codex"]))
        );

        // Step 4: plugin is held -> stays untouched even when declared is empty
        let plan4 = plan_plugin_mcp_sync(
            &plan3.next_entries,
            &[],
            &["acme.toolkit".to_string()],
            &HashMap::new(),
        )
        .unwrap();
        assert!(!plan4.changed);
        assert_eq!(plan4.next_entries.len(), 2);

        // Step 5: plugin removed (not held) -> only user entry remains
        let plan5 =
            plan_plugin_mcp_sync(&plan3.next_entries, &[], &[], &HashMap::new()).unwrap();
        assert!(plan5.changed);
        assert_eq!(plan5.next_entries.len(), 1);
        assert_eq!(plan5.next_entries[0].id, "user_entry_1");
    }

    #[test]
    fn free_bot_tool_name_truncates_at_64_chars() {
        let base = "a".repeat(64);
        let taken = HashSet::from([base.clone()]);
        let next = free_bot_tool_name(&base, &taken);
        assert_eq!(next.len(), 64);
        assert!(next.ends_with("-2"));
    }
}
