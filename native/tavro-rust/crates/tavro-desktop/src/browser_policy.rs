use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::HashSet;
use std::io::{BufRead, Write};

pub const MAX_BROWSER_URL_BYTES: usize = 8 * 1024;
pub const MAX_SNAPSHOT_LINES: usize = 8 * 1024;
pub const SNAPSHOT_PAGE_CHARS: usize = 6_000;
pub const SNAPSHOT_LINE_CHARS: usize = 200;
pub const AGENT_BROWSER_TEXT_ARGUMENT_MAX_BYTES: usize = 8 * 1024;
pub const MAX_COOKIE_SCOPE_DOMAINS: usize = 4_096;

const AUTO_GRANTED_PERMISSIONS: &[&str] = &[
    "fullscreen",
    "clipboard-sanitized-write",
    "persistent-storage",
    "pointerLock",
    "storage-access",
];

const NEVER_EXTERNAL_APP_PROTOCOLS: &[&str] = &[
    "about:",
    "afp:",
    "blob:",
    "chrome:",
    "chrome-extension:",
    "tavro-ext:",
    "data:",
    "devtools:",
    "disk:",
    "disks:",
    "file:",
    "filesystem:",
    "hcp:",
    "http:",
    "https:",
    "ie.http:",
    "javascript:",
    "ms-help:",
    "nntp:",
    "res:",
    "shell:",
    "vbscript:",
    "view-source:",
    "vnd.ms.radio:",
    "tavro-doc:",
];

const BROWSER_SITE_PERMISSIONS_ORDER: &[&str] = &[
    "camera",
    "microphone",
    "location",
    "notifications",
    "clipboard",
    "midi",
    "window-management",
    "idle-detection",
    "local-network",
];

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct GuestNavigationDecision {
    pub action: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub normalized_url: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub reason: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct PopupIntentDecision {
    pub is_tab_request: bool,
    pub is_blank: bool,
    pub is_oauth: bool,
    pub is_new_tab_intent: bool,
    pub waits_for_opener: bool,
    pub normalized_url: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct SnapshotOptionsInput {
    #[serde(default)]
    pub interactive: bool,
    #[serde(default)]
    pub compact: bool,
    pub depth: Option<u32>,
    pub selector: Option<String>,
    #[serde(default)]
    pub urls: bool,
    #[serde(default)]
    pub delta: bool,
    #[serde(default)]
    pub full: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct BudgetedPageChange {
    pub kind: String,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub lines: Vec<String>,
    pub removed_lines: u64,
    pub full: bool,
    pub truncated: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct TextArgumentBudgetResult {
    pub allowed: bool,
    pub byte_length: usize,
    pub max_bytes: usize,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(tag = "op", rename_all = "snake_case", rename_all_fields = "camelCase")]
pub enum BrowserPolicyRequest {
    NormalizeNavigationUrl {
        url: String,
    },
    EvaluateGuestNavigation {
        url: String,
        current_url: Option<String>,
    },
    ToExternalAppUrl {
        url: Option<String>,
    },
    EvaluatePopupIntent {
        url: String,
        frame_name: String,
        disposition: String,
        #[serde(default)]
        has_post_body: bool,
        #[serde(default)]
        from_this_desktop: bool,
    },
    EvaluateSessionPermission {
        permission: String,
        media_types: Option<Vec<String>>,
    },
    NormalizeCookieDomain {
        domain: String,
    },
    CookieDomainInImportedScope {
        imported_domains: Vec<String>,
        candidate_domain: String,
        host_only: bool,
    },
    ReadPageChange {
        reply: Value,
    },
    BuildSnapshotArgs {
        options: SnapshotOptionsInput,
    },
    CheckTextArgumentBudget {
        text: String,
    },
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BrowserPolicyResponse {
    pub ok: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub result: Option<Value>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
}

fn has_control_or_null(s: &str) -> bool {
    s.bytes().any(|b| b < 0x20 || b == 0x7f)
}

pub fn parse_scheme(raw: &str) -> Option<(&str, &str)> {
    let trimmed = raw.trim();
    if trimmed.is_empty() || trimmed.len() > MAX_BROWSER_URL_BYTES || has_control_or_null(trimmed) {
        return None;
    }
    let colon = trimmed.find(':')?;
    let scheme = &trimmed[..colon];
    if scheme.is_empty()
        || !scheme.bytes().enumerate().all(|(i, b)| {
            if i == 0 {
                b.is_ascii_alphabetic()
            } else {
                b.is_ascii_alphanumeric() || b == b'+' || b == b'-' || b == b'.'
            }
        })
    {
        return None;
    }
    Some((scheme, &trimmed[colon + 1..]))
}

pub struct ParsedHttpUrl {
    pub scheme: String,
    pub host: String,
    pub port: Option<u16>,
    pub origin: String,
    pub href: String,
    pub path_and_query: String,
}

pub fn parse_http_url(raw: &str) -> Option<ParsedHttpUrl> {
    let (scheme_raw, rest) = parse_scheme(raw)?;
    let scheme = scheme_raw.to_ascii_lowercase();
    if scheme != "http" && scheme != "https" {
        return None;
    }
    let after_slashes = rest.strip_prefix("//")?;
    let authority_end = after_slashes
        .find(['/', '?', '#'])
        .unwrap_or(after_slashes.len());
    let authority = &after_slashes[..authority_end];
    let suffix = &after_slashes[authority_end..];

    if authority.is_empty() {
        return None;
    }
    // Strip optional userinfo@ for origin, reject empty host.
    let host_port = match authority.rfind('@') {
        Some(at) => &authority[at + 1..],
        None => authority,
    };
    if host_port.is_empty() {
        return None;
    }

    let (host, port_opt) = if host_port.starts_with('[') {
        let close = host_port.find(']')?;
        let ipv6 = host_port[..=close].to_ascii_lowercase();
        let after_bracket = &host_port[close + 1..];
        let port = if after_bracket.is_empty() {
            None
        } else {
            let p_str = after_bracket.strip_prefix(':')?;
            if p_str.is_empty() {
                None
            } else {
                let p: u16 = p_str.parse().ok()?;
                if p == 0 {
                    return None;
                }
                Some(p)
            }
        };
        (ipv6, port)
    } else if let Some(colon) = host_port.rfind(':') {
        let h = host_port[..colon].to_ascii_lowercase();
        let p_str = &host_port[colon + 1..];
        let port = if p_str.is_empty() {
            None
        } else {
            let p: u16 = p_str.parse().ok()?;
            if p == 0 {
                return None;
            }
            Some(p)
        };
        (h, port)
    } else {
        (host_port.to_ascii_lowercase(), None)
    };

    if host.is_empty() || host.contains(char::is_whitespace) {
        return None;
    }

    let default_port = if scheme == "https" { 443 } else { 80 };
    let effective_port = port_opt.filter(|&p| p != default_port);
    let origin = match effective_port {
        Some(p) => format!("{scheme}://{host}:{p}"),
        None => format!("{scheme}://{host}"),
    };
    let path_and_query = if suffix.is_empty() {
        "/".to_string()
    } else if suffix.starts_with('/') {
        suffix.to_string()
    } else {
        format!("/{suffix}")
    };
    let href = format!("{origin}{path_and_query}");
    Some(ParsedHttpUrl {
        scheme,
        host,
        port: effective_port,
        origin,
        href,
        path_and_query,
    })
}

pub fn normalize_browser_navigation_url(raw: &str) -> Option<String> {
    parse_http_url(raw).map(|u| u.href)
}

pub fn to_browser_external_app_url(raw: Option<&str>) -> Option<String> {
    let raw = raw?;
    let (scheme_raw, _) = parse_scheme(raw)?;
    let protocol = format!("{}:", scheme_raw.to_ascii_lowercase());
    if NEVER_EXTERNAL_APP_PROTOCOLS.contains(&protocol.as_str()) {
        return None;
    }
    Some(raw.trim().to_string())
}

fn extension_origin(raw: &str) -> Option<String> {
    let (scheme_raw, rest) = parse_scheme(raw)?;
    if !scheme_raw.eq_ignore_ascii_case("chrome-extension") {
        return None;
    }
    let after = rest.strip_prefix("//")?;
    let host_end = after.find(['/', '?', '#']).unwrap_or(after.len());
    let host = &after[..host_end];
    if host.is_empty() {
        return None;
    }
    Some(format!("chrome-extension://{}", host.to_ascii_lowercase()))
}

pub fn evaluate_guest_navigation(
    url: &str,
    current_url: Option<&str>,
) -> GuestNavigationDecision {
    let trimmed = url.trim();
    if trimmed.starts_with("blob:https://") || trimmed.starts_with("blob:http://") {
        return GuestNavigationDecision {
            action: "allow".to_string(),
            normalized_url: Some(trimmed.to_string()),
            reason: None,
        };
    }
    if trimmed.to_ascii_lowercase().starts_with("file:") {
        return GuestNavigationDecision {
            action: "deny".to_string(),
            normalized_url: None,
            reason: Some("file_navigation_blocked".to_string()),
        };
    }
    if trimmed.to_ascii_lowercase().starts_with("chrome-extension:") {
        let target_ext = extension_origin(trimmed);
        let current_ext = current_url.and_then(extension_origin);
        if target_ext.is_some() && target_ext == current_ext {
            return GuestNavigationDecision {
                action: "allow".to_string(),
                normalized_url: Some(trimmed.to_string()),
                reason: None,
            };
        }
        return GuestNavigationDecision {
            action: "deny".to_string(),
            normalized_url: None,
            reason: Some("cross_extension_navigation_blocked".to_string()),
        };
    }
    if let Some(normalized) = normalize_browser_navigation_url(trimmed) {
        return GuestNavigationDecision {
            action: "allow".to_string(),
            normalized_url: Some(normalized),
            reason: None,
        };
    }
    if let Some(ext_url) = to_browser_external_app_url(Some(trimmed)) {
        return GuestNavigationDecision {
            action: "external_app".to_string(),
            normalized_url: Some(ext_url),
            reason: Some("external_protocol".to_string()),
        };
    }
    GuestNavigationDecision {
        action: "deny".to_string(),
        normalized_url: None,
        reason: Some("blocked_protocol".to_string()),
    }
}

pub fn is_blank_browser_popup_url(raw: &str) -> bool {
    let trimmed = raw.trim();
    let Some((scheme, rest)) = parse_scheme(trimmed) else {
        return false;
    };
    scheme.eq_ignore_ascii_case("about") && rest == "blank"
}

pub fn normalize_browser_popup_url(raw: &str) -> Option<String> {
    if is_blank_browser_popup_url(raw) {
        return Some("about:blank".to_string());
    }
    normalize_browser_navigation_url(raw)
}

pub fn is_oauth_authorization_url(raw: &str) -> bool {
    let Some(parsed) = parse_http_url(raw) else {
        return false;
    };
    let Some(q_idx) = parsed.path_and_query.find('?') else {
        return false;
    };
    let query = &parsed.path_and_query[q_idx + 1..];
    let query = query.split('#').next().unwrap_or(query);
    let mut has_client_id = false;
    let mut has_redirect_uri = false;
    let mut response_type_val: Option<String> = None;

    for pair in query.split('&') {
        let (k, v) = pair.split_once('=').unwrap_or((pair, ""));
        if k == "client_id" && !v.trim().is_empty() {
            has_client_id = true;
        } else if k == "redirect_uri" && !v.trim().is_empty() {
            has_redirect_uri = true;
        } else if k == "response_type" {
            let decoded = v.replace('+', " ");
            response_type_val = Some(decoded);
        }
    }

    if !has_client_id || !has_redirect_uri {
        return false;
    }
    let Some(rt) = response_type_val else {
        return false;
    };
    let types: Vec<&str> = rt.split_whitespace().collect();
    if types.is_empty() {
        return false;
    }
    if types.len() == 1 && types[0] == "none" {
        return true;
    }
    let unique: HashSet<&str> = types.iter().copied().collect();
    unique.len() == types.len()
        && types
            .iter()
            .all(|t| matches!(*t, "code" | "token" | "id_token"))
}

pub fn evaluate_popup_intent(
    url: &str,
    frame_name: &str,
    disposition: &str,
    has_post_body: bool,
    from_this_desktop: bool,
) -> PopupIntentDecision {
    let is_tab_request = frame_name.is_empty()
        && (disposition == "foreground-tab" || disposition == "background-tab")
        && !has_post_body;
    let is_blank = is_blank_browser_popup_url(url);
    let is_oauth = is_oauth_authorization_url(url);
    let is_new_tab_intent = is_tab_request && !is_blank && !is_oauth;
    let normalized_url = normalize_browser_popup_url(url);
    let waits_for_opener = from_this_desktop
        && disposition == "foreground-tab"
        && is_new_tab_intent
        && normalized_url.is_some();
    PopupIntentDecision {
        is_tab_request,
        is_blank,
        is_oauth,
        is_new_tab_intent,
        waits_for_opener,
        normalized_url,
    }
}

pub fn is_auto_granted_browser_session_permission(permission: &str) -> bool {
    AUTO_GRANTED_PERMISSIONS.contains(&permission)
}

pub fn browser_site_permissions_for(
    permission: &str,
    media_types: Option<&[String]>,
) -> Option<Vec<String>> {
    if permission == "media" {
        let mut requested = HashSet::new();
        if let Some(types) = media_types {
            for t in types {
                match t.as_str() {
                    "video" => {
                        requested.insert("camera");
                    }
                    "audio" => {
                        requested.insert("microphone");
                    }
                    _ => {}
                }
            }
        }
        let ordered = BROWSER_SITE_PERMISSIONS_ORDER
            .iter()
            .filter(|p| requested.contains(*p))
            .map(|p| (*p).to_string())
            .collect();
        return Some(ordered);
    }

    let mapped = match permission {
        "geolocation" => "location",
        "notifications" => "notifications",
        "clipboard-read" => "clipboard",
        "midi" | "midiSysex" => "midi",
        "window-management" => "window-management",
        "idle-detection" => "idle-detection",
        "local-network-access" | "local-network" | "loopback-network" => "local-network",
        _ => return None,
    };
    Some(vec![mapped.to_string()])
}

pub fn normalize_cookie_domain(domain: &str) -> Option<String> {
    let candidate = domain.trim().trim_start_matches('.');
    let is_bracketed_ipv6 = candidate.starts_with('[') && candidate.ends_with(']');
    if candidate.is_empty()
        || candidate.len() > 255
        || candidate
            .chars()
            .any(|c| matches!(c, '/' | '\\' | '@' | '?' | '#' | '%') || c.is_whitespace())
        || (!is_bracketed_ipv6 && candidate.contains(':'))
    {
        return None;
    }
    let normalized = candidate.to_ascii_lowercase();
    if normalized.ends_with('.') || normalized.contains("..") {
        return None;
    }
    Some(normalized)
}

pub fn domain_is_in_imported_scope(
    imported_domains: &[String],
    candidate_domain: &str,
    host_only: bool,
) -> bool {
    let Some(candidate) = normalize_cookie_domain(candidate_domain) else {
        return false;
    };
    let mut exact = HashSet::new();
    let mut ancestors = HashSet::new();
    let mut descendant_roots = HashSet::new();

    for raw in imported_domains.iter().take(MAX_COOKIE_SCOPE_DOMAINS) {
        let Some(norm) = normalize_cookie_domain(raw) else {
            continue;
        };
        if !exact.insert(norm.clone()) {
            continue;
        }
        if norm.contains('.') {
            descendant_roots.insert(norm.clone());
        }
        let labels: Vec<&str> = norm.split('.').collect();
        for i in 0..labels.len() {
            let suffix = labels[i..].join(".");
            ancestors.insert(suffix);
        }
    }

    if exact.contains(&candidate) {
        return true;
    }
    if !host_only && ancestors.contains(&candidate) {
        return true;
    }
    let labels: Vec<&str> = candidate.split('.').collect();
    for i in 0..labels.len() {
        let suffix = labels[i..].join(".");
        if descendant_roots.contains(&suffix) {
            return true;
        }
    }
    false
}

fn find_ref_token(line: &str) -> Option<&str> {
    let bytes = line.as_bytes();
    let mut i = 0;
    while let Some(pos) = line[i..].find("ref=e") {
        let abs = i + pos;
        let word_boundary = abs == 0 || !bytes[abs - 1].is_ascii_alphanumeric() && bytes[abs - 1] != b'_';
        if word_boundary {
            let after_e = abs + 5;
            let digits_end = line[after_e..]
                .find(|c: char| !c.is_ascii_digit())
                .map(|d| after_e + d)
                .unwrap_or(line.len());
            if digits_end > after_e {
                return Some(&line[abs..digits_end]);
            }
        }
        i = abs + 5;
    }
    None
}

pub fn clip_snapshot_line(line: &str) -> String {
    let char_count = line.chars().count();
    if char_count <= SNAPSHOT_LINE_CHARS {
        return line.to_string();
    }
    let cut_byte = line
        .char_indices()
        .nth(SNAPSHOT_LINE_CHARS)
        .map(|(idx, _)| idx)
        .unwrap_or(line.len());
    let head = &line[..cut_byte];
    if let Some(ref_tok) = find_ref_token(line)
        && !head.contains(ref_tok)
    {
        return format!("{head}… [{ref_tok}]");
    }
    format!("{head}…")
}

pub fn budget_snapshot_lines(
    lines: &[String],
    removed_lines: u64,
    full: bool,
) -> BudgetedPageChange {
    let mut kept = Vec::new();
    let mut chars = 0usize;
    let mut clipped = false;
    let bounded_len = lines.len().min(MAX_SNAPSHOT_LINES);
    for line in lines.iter().take(bounded_len) {
        let kept_line = clip_snapshot_line(line);
        let kept_chars = kept_line.chars().count();
        if chars + kept_chars > SNAPSHOT_PAGE_CHARS {
            break;
        }
        if kept_line != *line {
            clipped = true;
        }
        chars += kept_chars + 1;
        kept.push(kept_line);
    }
    let truncated = clipped || kept.len() < lines.len();
    BudgetedPageChange {
        kind: "lines".to_string(),
        lines: kept,
        removed_lines,
        full,
        truncated,
    }
}

pub fn read_page_change(reply: &Value) -> Option<BudgetedPageChange> {
    let snapshot = reply.as_object()?.get("snapshot")?.as_object()?;
    let kind = snapshot.get("kind")?.as_str()?;
    if kind == "unchanged" {
        return Some(BudgetedPageChange {
            kind: "unchanged".to_string(),
            lines: Vec::new(),
            removed_lines: 0,
            full: false,
            truncated: false,
        });
    }
    if kind == "full" {
        let tree = snapshot.get("tree")?.as_str()?;
        let lines: Vec<String> = tree.split('\n').map(str::to_string).collect();
        return Some(budget_snapshot_lines(&lines, 0, true));
    }
    if kind == "delta" {
        let change = snapshot.get("treeChange")?.as_object()?;
        let raw_lines = change.get("lines")?.as_array()?;
        let lines: Vec<String> = raw_lines
            .iter()
            .filter_map(|v| v.as_str().map(str::to_string))
            .collect();
        let removed = change
            .get("deleteCount")
            .and_then(|v| v.as_u64())
            .unwrap_or(0);
        return Some(budget_snapshot_lines(&lines, removed, false));
    }
    None
}

pub fn build_snapshot_args(options: &SnapshotOptionsInput) -> Vec<String> {
    let mut args = vec!["snapshot".to_string()];
    if options.interactive {
        args.push("-i".to_string());
    }
    if options.compact {
        args.push("-c".to_string());
    }
    if let Some(depth) = options.depth {
        args.push("-d".to_string());
        args.push(depth.to_string());
    }
    if let Some(selector) = &options.selector
        && !selector.is_empty()
    {
        args.push("-s".to_string());
        args.push(selector.clone());
    }
    if options.urls {
        args.push("-u".to_string());
    }
    if options.delta {
        args.push("--delta".to_string());
    }
    if options.full {
        args.push("--full".to_string());
    }
    args
}

pub fn check_text_argument_budget(text: &str) -> TextArgumentBudgetResult {
    let byte_length = text.len();
    TextArgumentBudgetResult {
        allowed: byte_length <= AGENT_BROWSER_TEXT_ARGUMENT_MAX_BYTES,
        byte_length,
        max_bytes: AGENT_BROWSER_TEXT_ARGUMENT_MAX_BYTES,
    }
}

pub fn handle_browser_policy_request(request: BrowserPolicyRequest) -> BrowserPolicyResponse {
    match request {
        BrowserPolicyRequest::NormalizeNavigationUrl { url } => BrowserPolicyResponse {
            ok: true,
            result: Some(serde_json::json!(normalize_browser_navigation_url(&url))),
            error: None,
        },
        BrowserPolicyRequest::EvaluateGuestNavigation { url, current_url } => {
            BrowserPolicyResponse {
                ok: true,
                result: Some(serde_json::json!(evaluate_guest_navigation(
                    &url,
                    current_url.as_deref()
                ))),
                error: None,
            }
        }
        BrowserPolicyRequest::ToExternalAppUrl { url } => BrowserPolicyResponse {
            ok: true,
            result: Some(serde_json::json!(to_browser_external_app_url(url.as_deref()))),
            error: None,
        },
        BrowserPolicyRequest::EvaluatePopupIntent {
            url,
            frame_name,
            disposition,
            has_post_body,
            from_this_desktop,
        } => BrowserPolicyResponse {
            ok: true,
            result: Some(serde_json::json!(evaluate_popup_intent(
                &url,
                &frame_name,
                &disposition,
                has_post_body,
                from_this_desktop
            ))),
            error: None,
        },
        BrowserPolicyRequest::EvaluateSessionPermission {
            permission,
            media_types,
        } => {
            let auto_granted = is_auto_granted_browser_session_permission(&permission);
            let site_permissions =
                browser_site_permissions_for(&permission, media_types.as_deref());
            BrowserPolicyResponse {
                ok: true,
                result: Some(serde_json::json!({
                    "autoGranted": auto_granted,
                    "sitePermissions": site_permissions,
                })),
                error: None,
            }
        }
        BrowserPolicyRequest::NormalizeCookieDomain { domain } => BrowserPolicyResponse {
            ok: true,
            result: Some(serde_json::json!(normalize_cookie_domain(&domain))),
            error: None,
        },
        BrowserPolicyRequest::CookieDomainInImportedScope {
            imported_domains,
            candidate_domain,
            host_only,
        } => BrowserPolicyResponse {
            ok: true,
            result: Some(serde_json::json!({
                "inScope": domain_is_in_imported_scope(&imported_domains, &candidate_domain, host_only)
            })),
            error: None,
        },
        BrowserPolicyRequest::ReadPageChange { reply } => BrowserPolicyResponse {
            ok: true,
            result: Some(serde_json::json!(read_page_change(&reply))),
            error: None,
        },
        BrowserPolicyRequest::BuildSnapshotArgs { options } => BrowserPolicyResponse {
            ok: true,
            result: Some(serde_json::json!({ "args": build_snapshot_args(&options) })),
            error: None,
        },
        BrowserPolicyRequest::CheckTextArgumentBudget { text } => BrowserPolicyResponse {
            ok: true,
            result: Some(serde_json::json!(check_text_argument_budget(&text))),
            error: None,
        },
    }
}

pub fn serve_browser_policy<R: BufRead, W: Write>(
    reader: R,
    mut writer: W,
) -> std::io::Result<()> {
    for line_res in reader.lines() {
        let line = line_res?;
        let trimmed = line.trim();
        if trimmed.is_empty() {
            continue;
        }
        let response = match serde_json::from_str::<BrowserPolicyRequest>(trimmed) {
            Ok(req) => handle_browser_policy_request(req),
            Err(err) => BrowserPolicyResponse {
                ok: false,
                result: None,
                error: Some(format!("invalid_request: {err}")),
            },
        };
        serde_json::to_writer(&mut writer, &response)?;
        writer.write_all(b"\n")?;
        writer.flush()?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn guest_navigation_blocks_file_and_javascript_and_allows_https_blob() {
        assert_eq!(
            evaluate_guest_navigation("file:///etc/passwd", None).action,
            "deny"
        );
        assert_eq!(
            evaluate_guest_navigation("javascript:alert(1)", None).action,
            "deny"
        );
        assert_eq!(
            evaluate_guest_navigation("blob:https://example.com/123", None).action,
            "allow"
        );
        assert_eq!(
            evaluate_guest_navigation("https://Example.COM:443/login", None),
            GuestNavigationDecision {
                action: "allow".to_string(),
                normalized_url: Some("https://example.com/login".to_string()),
                reason: None
            }
        );
        assert_eq!(
            evaluate_guest_navigation("slack://open?team=T1", None).action,
            "external_app"
        );
    }

    #[test]
    fn snapshot_clip_preserves_ref_and_enforces_page_budget() {
        let long_line = format!("button \"{}\" ref=e42", "x".repeat(250));
        let clipped = clip_snapshot_line(&long_line);
        assert!(clipped.ends_with("… [ref=e42]"));
        assert!(clipped.chars().count() < long_line.chars().count());

        let many_lines: Vec<String> = (0..100).map(|i| format!("line-{i}-{}", "a".repeat(120))).collect();
        let budgeted = budget_snapshot_lines(&many_lines, 3, false);
        assert!(budgeted.truncated);
        assert!(budgeted.lines.len() < many_lines.len());
    }

    #[test]
    fn session_permission_media_preserves_camera_before_microphone() {
        assert!(is_auto_granted_browser_session_permission("fullscreen"));
        assert!(!is_auto_granted_browser_session_permission("geolocation"));
        let perms = browser_site_permissions_for(
            "media",
            Some(&["audio".to_string(), "video".to_string()]),
        );
        assert_eq!(
            perms,
            Some(vec!["camera".to_string(), "microphone".to_string()])
        );
    }
}
