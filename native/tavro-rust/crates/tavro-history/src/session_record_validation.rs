use serde_json::{Map, Value};

const MAX_REWIND_RETAINED: usize = 10_000;
const MAX_CONTEXT_MODEL_ID_CHARS: usize = 256;
const MAX_CONTEXT_CATEGORIES: usize = 64;
const MAX_CONTEXT_CATEGORY_NAME_CHARS: usize = 80;
const BOUNDED_COMPONENT_PATTERN_PREFIX: &str = "~tavro-oversized~";

fn js_len(value: &str) -> usize {
    value.encode_utf16().count()
}

fn is_js_whitespace(ch: char) -> bool {
    matches!(
        ch,
        '\u{0009}'..='\u{000D}'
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

fn js_trim(value: &str) -> &str {
    value.trim_matches(is_js_whitespace)
}

fn is_journal_tag(value: &str) -> bool {
    value.chars().any(|ch| !is_js_whitespace(ch))
}

fn is_number(value: &Value) -> bool {
    value.as_f64().is_some_and(f64::is_finite)
}

fn is_integer(value: &Value) -> bool {
    if value.as_i64().is_some() {
        return true;
    }
    if let Some(unsigned) = value.as_u64() {
        return (unsigned as f64).is_finite() && (unsigned as f64).fract() == 0.0;
    }
    value
        .as_f64()
        .is_some_and(|number| number.is_finite() && number.fract() == 0.0)
}

fn is_nonneg_integer(value: &Value) -> bool {
    is_integer(value) && value.as_f64().is_some_and(|number| number >= 0.0)
}

fn is_positive_integer(value: &Value) -> bool {
    is_integer(value) && value.as_f64().is_some_and(|number| number > 0.0)
}

fn is_safe_integer(value: &Value) -> bool {
    if let Some(integer) = value.as_i64() {
        return (-9_007_199_254_740_991..=9_007_199_254_740_991).contains(&integer);
    }
    value.as_f64().is_some_and(|number| {
        number.is_finite()
            && number.fract() == 0.0
            && (-9_007_199_254_740_991.0..=9_007_199_254_740_991.0).contains(&number)
    })
}

fn is_nonneg_safe_integer(value: &Value) -> bool {
    is_safe_integer(value) && value.as_f64().is_some_and(|number| number >= 0.0)
}

fn is_string_min(value: &Value, min: usize) -> bool {
    value
        .as_str()
        .is_some_and(|text| js_len(text) >= min)
}

fn is_string_min_max(value: &Value, min: usize, max: usize) -> bool {
    value
        .as_str()
        .is_some_and(|text| (min..=max).contains(&js_len(text)))
}

fn is_object(value: &Value) -> bool {
    value.is_object()
}

fn field<'a>(object: &'a Map<String, Value>, key: &str) -> Option<&'a Value> {
    object.get(key)
}

fn optional_bool(object: &Map<String, Value>, key: &str) -> bool {
    match field(object, key) {
        None => true,
        Some(value) => value.is_boolean(),
    }
}

fn optional_true(object: &Map<String, Value>, key: &str) -> bool {
    match field(object, key) {
        None => true,
        Some(value) => value.as_bool() == Some(true),
    }
}

fn optional_string(object: &Map<String, Value>, key: &str) -> bool {
    match field(object, key) {
        None => true,
        Some(value) => value.is_string(),
    }
}

fn optional_string_min(object: &Map<String, Value>, key: &str, min: usize) -> bool {
    match field(object, key) {
        None => true,
        Some(value) => is_string_min(value, min),
    }
}

fn optional_key(object: &Map<String, Value>, key: &str) -> bool {
    match field(object, key) {
        None => true,
        Some(value) => is_rewind_key(value),
    }
}

fn optional_number(object: &Map<String, Value>, key: &str) -> bool {
    match field(object, key) {
        None => true,
        Some(value) => is_number(value),
    }
}

fn optional_integer(object: &Map<String, Value>, key: &str) -> bool {
    match field(object, key) {
        None => true,
        Some(value) => is_integer(value),
    }
}

fn optional_nonneg_integer(object: &Map<String, Value>, key: &str) -> bool {
    match field(object, key) {
        None => true,
        Some(value) => is_nonneg_integer(value),
    }
}

fn optional_positive_integer(object: &Map<String, Value>, key: &str) -> bool {
    match field(object, key) {
        None => true,
        Some(value) => is_positive_integer(value),
    }
}

fn is_hex64(value: &str) -> bool {
    value.len() == 64 && value.bytes().all(|byte| byte.is_ascii_hexdigit() && !byte.is_ascii_uppercase())
}

fn account_suffix_valid(value: &str) -> bool {
    let bytes = value.as_bytes();
    (1..=128).contains(&bytes.len())
        && bytes
            .iter()
            .all(|byte| byte.is_ascii_alphanumeric() || *byte == b'_' || *byte == b'-')
}

fn is_cc_switch_provider_id(value: &str) -> bool {
    (value.starts_with("ccs-") && value.len() == 68 && is_hex64(&value[4..]))
        || value
            .strip_prefix("account:")
            .is_some_and(account_suffix_valid)
        || value
            .strip_prefix("antigravity-account:")
            .is_some_and(account_suffix_valid)
}

fn is_cc_switch_model_id(value: &str) -> bool {
    let length = js_len(value);
    (1..=512).contains(&length)
        && js_trim(value) == value
        && !value.contains("://")
        && !value.chars().any(char::is_control)
}

fn is_cc_switch_effort(value: &str) -> bool {
    let bytes = value.as_bytes();
    (1..=32).contains(&bytes.len())
        && bytes
            .iter()
            .all(|byte| byte.is_ascii_alphanumeric() || *byte == b'_' || *byte == b'-')
        && value != "default"
}

fn is_cc_switch_route(value: &Value) -> bool {
    let Some(object) = value.as_object() else {
        return false;
    };
    if !object.keys().all(|key| {
        matches!(key.as_str(), "app" | "providerId" | "model" | "effort")
    }) {
        return false;
    }
    let app_ok = object
        .get("app")
        .and_then(Value::as_str)
        .is_some_and(|app| matches!(app, "claude" | "codex" | "antigravity"));
    let provider_ok = object
        .get("providerId")
        .and_then(Value::as_str)
        .is_some_and(is_cc_switch_provider_id);
    let model_ok = object
        .get("model")
        .and_then(Value::as_str)
        .is_some_and(is_cc_switch_model_id);
    let effort_ok = match object.get("effort") {
        None => true,
        Some(value) => value.as_str().is_some_and(is_cc_switch_effort),
    };
    app_ok && provider_ok && model_ok && effort_ok
}

fn is_cc_switch_route_binding(value: &Value, provider: &str) -> bool {
    let Some(object) = value.as_object() else {
        return false;
    };
    if !object.keys().all(|key| {
        matches!(key.as_str(), "route" | "endpointIdentity" | "source")
    }) {
        return false;
    }
    let route_ok = object.get("route").is_some_and(|route| {
        is_cc_switch_route(route)
            && route.get("app").and_then(Value::as_str) == Some(provider)
    });
    let endpoint_ok = object
        .get("endpointIdentity")
        .and_then(Value::as_str)
        .is_some_and(is_hex64);
    let source_ok = match object.get("source") {
        None => true,
        Some(value) => value.as_str() == Some("official"),
    };
    route_ok && endpoint_ok && source_ok
}

fn validate_cc_switch_fields(object: &Map<String, Value>, provider: &str) -> bool {
    let binding = object.get("ccSwitch");
    let reset = object.get("ccSwitchReset");
    let binding_ok = match binding {
        None => true,
        Some(value) => is_cc_switch_route_binding(value, provider),
    };
    let reset_ok = match reset {
        None => true,
        Some(value) => value.as_bool() == Some(true) && binding.is_none(),
    };
    binding_ok && reset_ok
}

fn validate_usage_limit_continue_cancel(value: &Value) -> bool {
    let Some(object) = value.as_object() else {
        return false;
    };
    let turn_ok = object
        .get("turnItemId")
        .and_then(Value::as_str)
        .is_some_and(|text| !text.is_empty());
    let resets_ok = object.get("resetsAt").is_some_and(is_number);
    let cancelled_ok = match object.get("cancelled") {
        None => true,
        Some(value) => value.is_boolean(),
    };
    turn_ok && resets_ok && cancelled_ok
}

fn validate_simple_object_fields(object: &Map<String, Value>) -> bool {
    match object.get("usageLimitContinueCancel") {
        None => true,
        Some(value) => validate_usage_limit_continue_cancel(value),
    }
}

fn is_rewind_key(value: &Value) -> bool {
    value
        .as_str()
        .is_some_and(|text| (1..=4096).contains(&js_len(text)))
}

fn hex_value(byte: u8) -> Option<u8> {
    match byte {
        b'0'..=b'9' => Some(byte - b'0'),
        b'a'..=b'f' => Some(byte - b'a' + 10),
        b'A'..=b'F' => Some(byte - b'A' + 10),
        _ => None,
    }
}

fn decode_uri_component(raw: &str) -> Option<String> {
    let bytes = raw.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut index = 0;
    while index < bytes.len() {
        if bytes[index] == b'%' {
            let high = hex_value(*bytes.get(index + 1)?)?;
            let low = hex_value(*bytes.get(index + 2)?)?;
            out.push((high << 4) | low);
            index += 3;
        } else {
            let character = raw[index..].chars().next()?;
            let mut buffer = [0_u8; 4];
            out.extend_from_slice(character.encode_utf8(&mut buffer).as_bytes());
            index += character.len_utf8();
        }
    }
    String::from_utf8(out).ok()
}

fn is_bounded_component_representation(value: &str) -> bool {
    let Some(marker) = value.find(BOUNDED_COMPONENT_PATTERN_PREFIX) else {
        return false;
    };
    if js_len(&value[..marker]) > 40 {
        return false;
    }
    let rest = &value[marker + BOUNDED_COMPONENT_PATTERN_PREFIX.len()..];
    let Some((digits, hash)) = rest.split_once('~') else {
        return false;
    };
    if digits.is_empty()
        || digits.starts_with('0')
        || !digits.bytes().all(|byte| byte.is_ascii_digit())
    {
        return false;
    }
    hash.len() == 16
        && hash
            .bytes()
            .all(|byte| matches!(byte, b'0'..=b'9' | b'a'..=b'f'))
}

fn decode_component(part: &str) -> Option<(String, bool)> {
    let tagged = part.starts_with("%FF");
    let body = if tagged { &part[3..] } else { part };
    let value = decode_uri_component(body)?;
    if tagged && !is_bounded_component_representation(&value) {
        return None;
    }
    Some((value, tagged))
}

fn parse_js_number_ordinal(raw: &str) -> Option<i64> {
    let trimmed = js_trim(raw);
    if trimmed.is_empty() {
        return Some(0);
    }
    let parsed = trimmed.parse::<f64>().ok()?;
    if !parsed.is_finite() || parsed.fract() != 0.0 || parsed < 0.0 || parsed > 9_007_199_254_740_991.0 {
        return None;
    }
    Some(parsed as i64)
}

fn is_parseable_journal_item_key(key: &str) -> bool {
    let mut parts = Vec::new();
    let mut preserve_exact_key = false;
    for part in key.split(':') {
        let Some((value, tagged)) = decode_component(part) else {
            return false;
        };
        preserve_exact_key |= tagged || is_bounded_component_representation(&value);
        parts.push(value);
    }
    let _ = preserve_exact_key;
    let Some((provider, rest)) = parts.split_first() else {
        return false;
    };
    match (provider.as_str(), rest.len()) {
        ("codex", 3) => parse_js_number_ordinal(&rest[2]).is_some(),
        ("claude", 2) | ("tavro", 1) | ("legacy", 3) => true,
        _ => false,
    }
}

fn validate_turn_scope(value: &Value) -> bool {
    let Some(object) = value.as_object() else {
        return false;
    };
    let kind_ok = object
        .get("kind")
        .and_then(Value::as_str)
        .is_some_and(|text| !text.is_empty());
    let turn_ok = match object.get("turnItemId") {
        None => true,
        Some(value) => value.as_str().is_some_and(|text| !text.is_empty()),
    };
    kind_ok && turn_ok
}

fn validate_bounded_payload(value: &Value) -> bool {
    let Some(object) = value.as_object() else {
        return false;
    };
    object.get("head").is_some_and(Value::is_string)
        && object.get("byteLength").is_some_and(is_number)
        && object.get("digest").is_some_and(Value::is_string)
        && object.get("truncated").is_some_and(Value::is_boolean)
}

fn validate_provider_frame(value: &Value) -> bool {
    let Some(object) = value.as_object() else {
        return false;
    };
    object.get("provider").is_some_and(Value::is_string)
        && object.get("kind").is_some_and(Value::is_string)
        && object
            .get("payload")
            .is_some_and(validate_bounded_payload)
}

fn validate_model_selection_frame(value: &Value) -> bool {
    let Some(object) = value.as_object() else {
        return false;
    };
    let model_ok = object
        .get("model")
        .is_some_and(|model| model.is_null() || model.is_string());
    let source_ok = object.get("source").is_some_and(Value::is_string);
    let source_name_ok = optional_string(object, "sourceName");
    let effort_ok = optional_string(object, "effort");
    model_ok && source_ok && source_name_ok && effort_ok
}

fn validate_context_clear(value: &Value) -> bool {
    let Some(object) = value.as_object() else {
        return false;
    };
    object
        .get("operationId")
        .is_some_and(|value| is_string_min_max(value, 1, 512))
        && object.get("afterFence").is_some_and(is_nonneg_integer)
        && object.get("clearedAt").is_some_and(is_nonneg_integer)
}

fn validate_thread_goal_object(value: &Value) -> bool {
    let Some(object) = value.as_object() else {
        return false;
    };
    let token_budget_ok = object
        .get("tokenBudget")
        .is_some_and(|value| value.is_null() || is_number(value));
    object.get("objective").is_some_and(Value::is_string)
        && object
            .get("status")
            .is_some_and(|value| is_string_min(value, 1))
        && token_budget_ok
        && object.get("tokensUsed").is_some_and(is_number)
        && object.get("timeUsedSeconds").is_some_and(is_number)
        && object.get("createdAt").is_some_and(is_number)
        && object.get("updatedAt").is_some_and(is_number)
}

fn validate_thread_goal(value: &Value) -> bool {
    let Some(object) = value.as_object() else {
        return false;
    };
    let Some(state) = object.get("state").and_then(Value::as_str) else {
        return false;
    };
    match state {
        "set" => object.get("goal").is_some_and(validate_thread_goal_object),
        "cleared" => true,
        other => is_journal_tag(other),
    }
}

fn validate_failure_fact(value: &Value) -> bool {
    let Some(object) = value.as_object() else {
        return false;
    };
    let kind_ok = object
        .get("kind")
        .is_some_and(|value| is_string_min(value, 1));
    let detail_ok = match object.get("detail") {
        None => true,
        Some(detail) => {
            let Some(detail_object) = detail.as_object() else {
                return false;
            };
            detail_object.get("text").is_some_and(Value::is_string)
                && detail_object
                    .get("audience")
                    .is_some_and(|value| is_string_min(value, 1))
        }
    };
    let refusal_ok = match object.get("refusal") {
        None => true,
        Some(refusal) => {
            let Some(refusal_object) = refusal.as_object() else {
                return false;
            };
            let code_ok = refusal_object
                .get("code")
                .is_some_and(|value| is_string_min(value, 1));
            let details_ok = match refusal_object.get("details") {
                None => true,
                Some(details) => is_object(details),
            };
            code_ok && details_ok
        }
    };
    let argument_ok = match object.get("argumentProblem") {
        None => true,
        Some(problem) => {
            let Some(problem_object) = problem.as_object() else {
                return false;
            };
            ["agent", "option", "problem"]
                .iter()
                .all(|key| problem_object.get(*key).is_some_and(Value::is_string))
        }
    };
    let timeout_ok = match object.get("requestTimeout") {
        None => true,
        Some(timeout) => is_object(timeout),
    };
    let update_ok = object.get("agentUpdate").is_none_or(|value| {
        value
            .as_str()
            .is_some_and(|text| js_len(text) <= 64)
    });
    kind_ok && detail_ok && refusal_ok && argument_ok && timeout_ok && update_ok
}

fn validate_provider_call_id(value: &Value) -> bool {
    value
        .as_str()
        .is_some_and(|text| js_trim(text).chars().next().is_some())
}

fn validate_tool_metadata(object: &Map<String, Value>) -> bool {
    let mcp_ok = match object.get("mcpIdentity") {
        None => true,
        Some(identity) => {
            let Some(identity_object) = identity.as_object() else {
                return false;
            };
            identity_object.get("server").is_some_and(Value::is_string)
                && identity_object.get("tool").is_some_and(Value::is_string)
        }
    };
    let exit_ok = optional_integer(object, "exitCode");
    let duration_ok = match object.get("durationMs") {
        None => true,
        Some(value) => is_number(value) && value.as_f64().is_some_and(|number| number >= 0.0),
    };
    let web_ok = match object.get("webSearchResults") {
        None => true,
        Some(results) => results.as_array().is_some_and(|items| {
            items.iter().all(|item| {
                item.as_object().is_some_and(|entry| {
                    entry.get("title").is_some_and(Value::is_string)
                        && entry.get("url").is_some_and(Value::is_string)
                })
            })
        }),
    };
    let image_ok = match object.get("outputImagePaths") {
        None => true,
        Some(paths) => paths
            .as_array()
            .is_some_and(|items| items.iter().all(Value::is_string)),
    };
    mcp_ok && exit_ok && duration_ok && web_ok && image_ok
}

fn validate_subagent_entry(object: &Map<String, Value>) -> bool {
    let required_ok = object.get("id").is_some_and(Value::is_string)
        && object.get("label").is_some_and(Value::is_string)
        && object
            .get("state")
            .is_some_and(|value| is_string_min(value, 1));
    if !required_ok {
        return false;
    }
    let optional_numbers = ["tokens", "startedAt", "settledAt"]
        .iter()
        .all(|key| optional_number(object, key));
    let optional_strings = ["agentType", "model", "effort", "lastMessage"]
        .iter()
        .all(|key| optional_string(object, key));
    let operation_ok = match object.get("operation") {
        None => true,
        Some(operation) => operation.as_object().is_some_and(|entry| {
            entry.get("toolName").is_some_and(Value::is_string)
                && entry.get("input").is_none_or(Value::is_string)
        }),
    };
    optional_numbers && optional_strings && operation_ok
}

fn validate_text_block(object: &Map<String, Value>) -> bool {
    let text_ok = object.get("text").is_some_and(Value::is_string);
    let presentation_ok = optional_string(object, "presentation");
    let tone_ok = optional_string(object, "tone");
    let model_ok = match object.get("modelSelection") {
        None => true,
        Some(value) => validate_model_selection_frame(value),
    };
    let frame_ok = match object.get("providerFrame") {
        None => true,
        Some(value) => validate_provider_frame(value),
    };
    text_ok && presentation_ok && tone_ok && model_ok && frame_ok
}

fn validate_block(value: &Value) -> bool {
    let Some(object) = value.as_object() else {
        return false;
    };
    let Some(tag) = object.get("type").and_then(Value::as_str) else {
        return false;
    };
    let known = matches!(
        tag,
        "text"
            | "tool-call"
            | "tool-result"
            | "image-ref"
            | "subagent-group"
            | "subagent"
            | "background-task"
    );
    if !known {
        return is_journal_tag(tag);
    }
    match tag {
        "text" => validate_text_block(object),
        "tool-call" => {
            let name_ok = object.get("name").is_some_and(Value::is_string);
            let call_id_ok = match object.get("callId") {
                None => true,
                Some(value) => validate_provider_call_id(value),
            };
            name_ok && call_id_ok && validate_tool_metadata(object)
        }
        "tool-result" => {
            object.get("output").is_some_and(Value::is_string)
                && optional_bool(object, "isError")
        }
        "image-ref" => {
            optional_string(object, "path")
                && optional_string(object, "url")
                && optional_string(object, "alt")
        }
        "subagent-group" => {
            object.get("groupId").is_some_and(Value::is_string)
                && object.get("agents").is_some_and(|agents| {
                    agents.as_array().is_some_and(|items| {
                        items.iter().all(|item| {
                            item.as_object().is_some_and(validate_subagent_entry)
                        })
                    })
                })
        }
        "subagent" => {
            validate_subagent_entry(object)
                && object.get("groupId").is_some_and(Value::is_string)
                && optional_string(object, "parentId")
                && optional_string(object, "run")
                && optional_string(object, "outcomeBasis")
                && optional_bool(object, "background")
        }
        "background-task" => {
            let required_ok = object
                .get("taskId")
                .is_some_and(|value| is_string_min(value, 1))
                && object
                    .get("kind")
                    .is_some_and(|value| is_string_min(value, 1))
                && object.get("label").is_some_and(Value::is_string)
                && object
                    .get("state")
                    .is_some_and(|value| is_string_min(value, 1));
            let optional_ok = ["parentToolUseId", "summary", "error", "outputFile"]
                .iter()
                .all(|key| optional_string(object, key))
                && ["tokens", "startedAt", "settledAt"]
                    .iter()
                    .all(|key| optional_number(object, key));
            required_ok && optional_ok
        }
        _ => false,
    }
}

fn validate_prompt_option(value: &Value) -> bool {
    let Some(object) = value.as_object() else {
        return false;
    };
    let intent_ok = match object.get("intent") {
        None => true,
        Some(intent) => intent.as_str().is_some_and(|text| {
            matches!(text, "allow_once" | "allow_always" | "reject_once" | "reject_always")
        }),
    };
    object.get("id").is_some_and(Value::is_string)
        && object.get("label").is_some_and(Value::is_string)
        && optional_string(object, "description")
        && optional_string(object, "preview")
        && intent_ok
}

fn validate_free_text_input(value: &Value) -> bool {
    let Some(object) = value.as_object() else {
        return false;
    };
    optional_bool(object, "allowEmpty")
        && optional_bool(object, "multiline")
        && optional_string(object, "initialValue")
        && optional_string(object, "placeholder")
}

fn validate_question_object(value: &Value) -> bool {
    let Some(object) = value.as_object() else {
        return false;
    };
    let required_ok = object.get("id").is_some_and(Value::is_string)
        && object.get("question").is_some_and(Value::is_string)
        && object.get("multiSelect").is_some_and(Value::is_boolean)
        && object.get("options").is_some_and(|options| {
            options
                .as_array()
                .is_some_and(|items| items.iter().all(validate_prompt_option))
        });
    let optional_ok = optional_string(object, "header")
        && optional_string(object, "freeTextQuestionId")
        && match object.get("freeTextInput") {
            None => true,
            Some(value) => validate_free_text_input(value),
        }
        && optional_true(object, "skippable");
    required_ok && optional_ok
}

fn validate_resolution(value: &Value) -> bool {
    let Some(object) = value.as_object() else {
        return false;
    };
    let required_ok = object
        .get("state")
        .is_some_and(|value| is_string_min(value, 1))
        && object
            .get("selectedOptionId")
            .is_some_and(|value| value.is_null() || value.is_string())
        && object
            .get("resolvedBy")
            .is_some_and(|value| value.is_null() || value.is_string())
        && object
            .get("resolvedAt")
            .is_some_and(|value| value.is_null() || is_number(value));
    let answers_ok = match object.get("answers") {
        None => true,
        Some(answers) => answers.as_array().is_some_and(|items| {
            items.iter().all(|item| {
                item.as_object().is_some_and(|entry| {
                    entry.get("questionId").is_some_and(Value::is_string)
                        && entry.get("optionIds").is_some_and(|ids| {
                            ids.as_array()
                                .is_some_and(|values| values.iter().all(Value::is_string))
                        })
                        && optional_string(entry, "other")
                })
            })
        }),
    };
    let device_ok = match object.get("resolvedByDevice") {
        None => true,
        Some(device) => device.as_object().is_some_and(|entry| {
            match entry.get("kind").and_then(Value::as_str) {
                Some("current") => true,
                Some("named") => entry.get("name").is_some_and(Value::is_string),
                _ => false,
            }
        }),
    };
    required_ok && answers_ok && device_ok
}

fn validate_approval_subject(value: &Value) -> bool {
    let Some(object) = value.as_object() else {
        return false;
    };
    let Some(kind) = object.get("kind").and_then(Value::as_str) else {
        return false;
    };
    match kind {
        "plan" => {
            object
                .get("text")
                .is_some_and(|value| is_string_min(value, 1))
                && optional_string(object, "filePath")
        }
        "url" => {
            object
                .get("url")
                .is_some_and(|value| is_string_min(value, 1))
                && optional_number(object, "completedAt")
        }
        other => is_journal_tag(other),
    }
}

fn validate_approval_matched_ask_rule(value: &Value) -> bool {
    let Some(object) = value.as_object() else {
        return false;
    };
    object.get("source").is_some_and(Value::is_string)
        && object.get("toolName").is_some_and(Value::is_string)
        && optional_string(object, "ruleContent")
}

fn validate_token_usage(value: &Value) -> bool {
    let Some(object) = value.as_object() else {
        return false;
    };
    ["inputTokens", "cacheCreationInputTokens", "cacheReadInputTokens", "outputTokens"]
        .iter()
        .all(|key| {
            object
                .get(*key)
                .is_some_and(|number| is_number(number) && number.as_f64().is_some_and(|v| v >= 0.0))
        })
}

fn validate_context_usage(value: &Value) -> bool {
    let Some(object) = value.as_object() else {
        return false;
    };
    let window_ok = match object.get("window") {
        None => true,
        Some(window) => window.as_object().is_some_and(|entry| {
            entry.get("tokens").is_some_and(|value| {
                is_number(value) && value.as_f64().is_some_and(|number| number > 0.0)
            }) && entry.get("capturedAt").is_some_and(is_number)
        }),
    };
    let used_ok = match object.get("used") {
        None => true,
        Some(used) => {
            let Some(entry) = used.as_object() else {
                return false;
            };
            let Some(kind) = entry.get("kind").and_then(Value::as_str) else {
                return false;
            };
            match kind {
                "unknown" => entry.get("capturedAt").is_some_and(is_number),
                "estimate" => {
                    entry.get("usage").is_some_and(validate_token_usage)
                        && entry.get("capturedAt").is_some_and(is_number)
                }
                "report" => {
                    let required_ok = entry
                        .get("model")
                        .is_some_and(|value| is_string_min_max(value, 1, MAX_CONTEXT_MODEL_ID_CHARS))
                        && entry.get("usedTokens").is_some_and(|value| {
                            is_number(value) && value.as_f64().is_some_and(|number| number >= 0.0)
                        })
                        && entry.get("windowTokens").is_some_and(|value| {
                            is_number(value) && value.as_f64().is_some_and(|number| number > 0.0)
                        })
                        && entry.get("percentage").is_some_and(is_number)
                        && entry.get("capturedAt").is_some_and(is_number);
                    let auto_ok = match entry.get("autoCompactAtTokens") {
                        None => true,
                        Some(value) => {
                            is_number(value) && value.as_f64().is_some_and(|number| number >= 0.0)
                        }
                    };
                    let categories_ok = entry.get("categories").is_some_and(|categories| {
                        categories.as_array().is_some_and(|items| {
                            items.len() <= MAX_CONTEXT_CATEGORIES
                                && items.iter().all(|item| {
                                    item.as_object().is_some_and(|category| {
                                        category.get("name").is_some_and(|value| {
                                            is_string_min_max(
                                                value,
                                                1,
                                                MAX_CONTEXT_CATEGORY_NAME_CHARS,
                                            )
                                        }) && category.get("tokens").is_some_and(|value| {
                                            is_number(value)
                                                && value.as_f64().is_some_and(|number| number >= 0.0)
                                        }) && optional_true(category, "deferred")
                                    })
                                })
                        })
                    });
                    required_ok && auto_ok && categories_ok
                }
                _ => false,
            }
        }
    };
    window_ok && used_ok
}

fn validate_turn_usage(value: &Value) -> bool {
    let Some(object) = value.as_object() else {
        return false;
    };
    let scope_ok = object
        .get("scope")
        .and_then(Value::as_str)
        .is_some_and(|scope| matches!(scope, "turn" | "last-request"));
    let model_ok = match object.get("model") {
        None => true,
        Some(value) => is_string_min_max(value, 1, MAX_CONTEXT_MODEL_ID_CHARS),
    };
    let provider_ok = match object.get("provider") {
        None => true,
        Some(value) => is_string_min_max(value, 1, MAX_CONTEXT_MODEL_ID_CHARS),
    };
    scope_ok
        && object.get("tokens").is_some_and(validate_token_usage)
        && model_ok
        && provider_ok
}

fn validate_turn_lifecycle(object: &Map<String, Value>) -> bool {
    let required_ok = object.get("turnId").is_some_and(Value::is_string)
        && object
            .get("state")
            .is_some_and(|value| is_string_min(value, 1));
    let outcome_ok = optional_string_min(object, "outcome", 1);
    let user_item_ok = optional_string_min(object, "userItemId", 1);
    let positive_time = |key: &str| match object.get(key) {
        None => true,
        Some(value) => is_number(value) && value.as_f64().is_some_and(|number| number > 0.0),
    };
    let duration_ok = match object.get("durationMs") {
        None => true,
        Some(value) => is_number(value) && value.as_f64().is_some_and(|number| number >= 0.0),
    };
    required_ok
        && outcome_ok
        && user_item_ok
        && positive_time("startedAt")
        && positive_time("requestedAt")
        && positive_time("completedAt")
        && duration_ok
}

fn validate_message_body(object: &Map<String, Value>) -> bool {
    let blocks_ok = object.get("blocks").is_some_and(|blocks| {
        blocks
            .as_array()
            .is_some_and(|items| items.iter().all(validate_block))
    });
    let command_ok = match object.get("command") {
        None => true,
        Some(command) => command.as_object().is_some_and(|entry| {
            entry
                .get("name")
                .is_some_and(|value| is_string_min(value, 1))
                && match entry.get("instructions") {
                    None => true,
                    Some(value) => is_string_min(value, 1),
                }
        }),
    };
    let skills_ok = match object.get("skills") {
        None => true,
        Some(skills) => skills.as_array().is_some_and(|items| {
            items.iter().all(|item| {
                item.as_object().is_some_and(|entry| {
                    entry
                        .get("name")
                        .is_some_and(|value| is_string_min(value, 1))
                        && entry
                            .get("path")
                            .is_some_and(|value| is_string_min(value, 1))
                })
            })
        }),
    };
    object
        .get("role")
        .is_some_and(|value| is_string_min(value, 1))
        && blocks_ok
        && optional_string(object, "translationOriginal")
        && optional_string_min(object, "sentAs", 1)
        && command_ok
        && skills_ok
        && optional_string_min(object, "state", 1)
        && optional_number(object, "completedAt")
}

fn validate_automation_ref(value: &Value) -> bool {
    let Some(object) = value.as_object() else {
        return false;
    };
    object
        .get("id")
        .is_some_and(|value| is_string_min(value, 1))
        && object.get("name").is_some_and(Value::is_string)
}

fn validate_bot_item_note_by(value: &Value) -> bool {
    if value
        .as_str()
        .is_some_and(|text| !text.is_empty())
    {
        return true;
    }
    let Some(object) = value.as_object() else {
        return false;
    };
    object.get("kind").and_then(Value::as_str) == Some("chat")
        && object
            .get("chatId")
            .is_some_and(|value| is_string_min(value, 1))
        && object
            .get("title")
            .is_some_and(|value| value.is_null() || value.is_string())
        && optional_true(object, "home")
}

fn validate_bot_body(kind: &str, object: &Map<String, Value>) -> Option<bool> {
    match kind {
        "automation-saved" => Some(
            object
                .get("change")
                .is_some_and(|value| is_string_min(value, 1))
                && object
                    .get("automation")
                    .is_some_and(validate_automation_ref),
        ),
        "tool-added" => Some(
            object
                .get("botId")
                .is_some_and(|value| is_string_min(value, 1))
                && object.get("tool").is_some_and(|tool| {
                    tool.as_object().is_some_and(|entry| {
                        entry
                            .get("name")
                            .is_some_and(|value| is_string_min(value, 1))
                            && entry.get("detail").is_some_and(Value::is_string)
                            && entry.get("remote").is_some_and(Value::is_boolean)
                    })
                })
                && object.get("addedAt").is_some_and(is_number),
        ),
        "wait-ended" => Some(
            object
                .get("automation")
                .is_some_and(validate_automation_ref)
                && object.get("ending").is_some_and(|ending| {
                    ending.as_object().is_some_and(|entry| {
                        entry
                            .get("kind")
                            .is_some_and(|value| is_string_min(value, 1))
                            && entry.get("at").is_some_and(is_number)
                    })
                }),
        ),
        "automation-run-not-started" => Some(
            object.get("run").is_some_and(|run| {
                run.as_object().is_some_and(|entry| {
                    entry
                        .get("runId")
                        .is_some_and(|value| is_string_min(value, 1))
                        && entry
                            .get("automation")
                            .is_some_and(validate_automation_ref)
                })
            }) && object.get("error").is_some_and(Value::is_string)
                && object.get("text").is_some_and(Value::is_string)
                && object.get("at").is_some_and(is_number),
        ),
        "bot-item-note" => Some(
            object
                .get("noteId")
                .is_some_and(|value| is_string_min(value, 1))
                && object.get("by").is_some_and(validate_bot_item_note_by)
                && object.get("entries").is_some_and(|entries| {
                    entries.as_array().is_some_and(|items| {
                        items.iter().all(|item| {
                            item.as_object().is_some_and(|entry| {
                                entry
                                    .get("uid")
                                    .is_some_and(|value| is_string_min(value, 1))
                                    && entry.get("number").is_some_and(is_integer)
                                    && entry.get("title").is_some_and(Value::is_string)
                                    && entry
                                        .get("status")
                                        .is_some_and(|value| is_string_min(value, 1))
                                    && entry
                                        .get("event")
                                        .is_some_and(|value| is_string_min(value, 1))
                            })
                        })
                    })
                }),
        ),
        _ => None,
    }
}

fn validate_item_body(value: &Value) -> bool {
    let Some(object) = value.as_object() else {
        return false;
    };
    let Some(kind) = object.get("kind").and_then(Value::as_str) else {
        return false;
    };
    if let Some(result) = validate_bot_body(kind, object) {
        return result;
    }
    let known = matches!(
        kind,
        "message"
            | "agent-start"
            | "agent-handoff"
            | "tool-call"
            | "diff"
            | "approval"
            | "question"
            | "status"
            | "turn"
    );
    if !known {
        return is_journal_tag(kind);
    }
    match kind {
        "message" => validate_message_body(object),
        "agent-start" => {
            object
                .get("dispatchId")
                .is_some_and(|value| is_string_min(value, 1))
                && object.get("task").is_some_and(Value::is_string)
                && optional_string_min(object, "agent", 1)
        }
        "agent-handoff" => {
            object
                .get("launchId")
                .is_some_and(|value| is_string_min(value, 1))
                && object.get("task").is_some_and(Value::is_string)
        }
        "tool-call" => {
            let required_ok = object.get("name").is_some_and(Value::is_string)
                && object
                    .get("state")
                    .is_some_and(|value| is_string_min(value, 1));
            let call_id_ok = match object.get("callId") {
                None => true,
                Some(value) => validate_provider_call_id(value),
            };
            let ended_ok = optional_string_min(object, "endedAs", 1);
            let output_ok = match object.get("output") {
                None => true,
                Some(value) => validate_bounded_payload(value),
            };
            required_ok && call_id_ok && ended_ok && output_ok && validate_tool_metadata(object)
        }
        "diff" => {
            object.get("path").is_some_and(Value::is_string)
                && match object.get("paths") {
                    None => true,
                    Some(paths) => paths
                        .as_array()
                        .is_some_and(|items| items.iter().all(Value::is_string)),
                }
                && object
                    .get("patch")
                    .is_some_and(validate_bounded_payload)
        }
        "approval" => {
            let required_ok = object.get("title").is_some_and(Value::is_string)
                && object
                    .get("detail")
                    .is_some_and(|value| value.is_null() || value.is_string())
                && object.get("options").is_some_and(|options| {
                    options
                        .as_array()
                        .is_some_and(|items| items.iter().all(validate_prompt_option))
                })
                && object.get("resolution").is_some_and(validate_resolution);
            let optional_ok = ["displayName", "toolName", "description", "decisionReason", "blockedPath"]
                .iter()
                .all(|key| optional_string(object, key))
                && match object.get("matchedAskRule") {
                    None => true,
                    Some(value) => validate_approval_matched_ask_rule(value),
                }
                && match object.get("subject") {
                    None => true,
                    Some(value) => validate_approval_subject(value),
                }
                && optional_true(object, "personOnly");
            required_ok && optional_ok
        }
        "question" => {
            let required_ok = object.get("question").is_some_and(Value::is_string)
                && object.get("options").is_some_and(|options| {
                    options
                        .as_array()
                        .is_some_and(|items| items.iter().all(validate_prompt_option))
                })
                && object.get("resolution").is_some_and(validate_resolution);
            let optional_ok = match object.get("questions") {
                None => true,
                Some(questions) => questions
                    .as_array()
                    .is_some_and(|items| items.iter().all(validate_question_object)),
            } && optional_string(object, "freeTextQuestionId")
                && match object.get("freeTextInput") {
                    None => true,
                    Some(value) => validate_free_text_input(value),
                };
            required_ok && optional_ok
        }
        "status" => {
            let required_ok = object.get("text").is_some_and(Value::is_string);
            let optional_ok = match object.get("modelSelection") {
                None => true,
                Some(value) => validate_model_selection_frame(value),
            } && optional_string(object, "presentation")
                && match object.get("contextClear") {
                    None => true,
                    Some(value) => validate_context_clear(value),
                }
                && optional_string(object, "tone")
                && match object.get("turnLifecycle") {
                    None => true,
                    Some(value) => value
                        .as_object()
                        .is_some_and(validate_turn_lifecycle),
                }
                && match object.get("providerFrame") {
                    None => true,
                    Some(value) => validate_provider_frame(value),
                }
                && match object.get("threadGoal") {
                    None => true,
                    Some(value) => validate_thread_goal(value),
                }
                && match object.get("failure") {
                    None => true,
                    Some(value) => validate_failure_fact(value),
                }
                && match object.get("tavroStop") {
                    None => true,
                    Some(value) => value.as_object().is_some_and(|entry| {
                        entry
                            .get("cause")
                            .is_some_and(|value| is_string_min(value, 1))
                    }),
                }
                && match object.get("forkedFrom") {
                    None => true,
                    Some(value) => value.as_object().is_some_and(|entry| {
                        entry
                            .get("sessionId")
                            .is_some_and(|value| is_string_min(value, 1))
                            && optional_true(entry, "sourceForked")
                            && optional_true(entry, "sourceMissing")
                    }),
                };
            required_ok && optional_ok
        }
        "turn" => {
            let lifecycle_ok = validate_turn_lifecycle(object);
            let context_ok = match object.get("contextUsage") {
                None => true,
                Some(value) => validate_context_usage(value),
            };
            let token_ok = match object.get("tokenUsage") {
                None => true,
                Some(value) => validate_turn_usage(value),
            };
            let provider_turn_ok = optional_string_min(object, "providerTurnId", 1);
            lifecycle_ok && context_ok && token_ok && provider_turn_ok
        }
        _ => false,
    }
}

fn validate_rewind_fork(value: &Value) -> bool {
    let Some(object) = value.as_object() else {
        return false;
    };
    let required_ok = object.get("sessionId").is_some_and(is_rewind_key)
        && object.get("sourceSessionId").is_some_and(is_rewind_key)
        && object.get("replacesSessionId").is_some_and(is_rewind_key);
    let optional_ok = optional_key(object, "throughEntryId")
        && optional_bool(object, "materialized")
        && optional_key(object, "resumeCursor")
        && match object.get("coverage") {
            None => true,
            Some(coverage) => coverage
                .as_array()
                .is_some_and(|items| items.iter().all(is_rewind_key)),
        };
    required_ok && optional_ok
}

fn validate_rewind_revert(value: &Value) -> bool {
    let Some(object) = value.as_object() else {
        return false;
    };
    object.get("threadId").is_some_and(is_rewind_key)
        && object.get("beforeTurnId").is_some_and(is_rewind_key)
        && object
            .get("keptTurnId")
            .is_some_and(|value| value.is_null() || is_rewind_key(value))
}

fn validate_rewind_retained_item(value: &Value) -> bool {
    let Some(object) = value.as_object() else {
        return false;
    };
    let item_ok = object.get("itemId").is_some_and(|item_id| {
        is_rewind_key(item_id)
            && item_id
                .as_str()
                .is_some_and(is_parseable_journal_item_key)
    });
    let body_ok = object.get("body").is_some_and(validate_item_body);
    let observed_ok = object.get("observedAt").is_some_and(is_number);
    let scope_ok = match object.get("turnScope") {
        None => true,
        Some(value) => validate_turn_scope(value),
    };
    let fence_ok = optional_nonneg_integer(object, "ownerFence")
        && optional_nonneg_integer(object, "executionOwner");
    let linkage_ok = ["agentId", "parentAgentId", "providerParentRef", "producerKind"]
        .iter()
        .all(|key| optional_string_min(object, key, 1))
        && optional_integer(object, "attempt");
    item_ok && body_ok && observed_ok && scope_ok && fence_ok && linkage_ok
}

fn validate_rewind(value: &Value) -> bool {
    let Some(object) = value.as_object() else {
        return false;
    };
    let required_ok = object.get("operationId").is_some_and(is_rewind_key)
        && object.get("callerKey").is_some_and(is_rewind_key)
        && object.get("itemId").is_some_and(is_rewind_key)
        && object.get("expectedEpoch").is_some_and(is_rewind_key)
        && object
            .get("phase")
            .and_then(Value::as_str)
            .is_some_and(|phase| {
                matches!(phase, "prepared" | "provider-succeeded" | "completed" | "refused")
            });
    if !required_ok {
        return false;
    }
    optional_key(object, "providerItemId")
        && optional_key(object, "contextClearOperationId")
        && optional_positive_integer(object, "contextClearSequence")
        && optional_key(object, "epoch")
        && optional_nonneg_integer(object, "sequence")
        && optional_bool(object, "hydrationVerified")
        && match object.get("providerFork") {
            None => true,
            Some(value) => validate_rewind_fork(value),
        }
        && match object.get("providerRevert") {
            None => true,
            Some(value) => validate_rewind_revert(value),
        }
        && match object.get("reason") {
            None => true,
            Some(value) => is_string_min_max(value, 1, 512),
        }
        && match object.get("retained") {
            None => true,
            Some(retained) => retained.as_array().is_some_and(|items| {
                items.len() <= MAX_REWIND_RETAINED
                    && items.iter().all(validate_rewind_retained_item)
            }),
        }
}

fn validate_provider_context_boundary(value: &Value, runtime_fence: i64) -> bool {
    let Some(object) = value.as_object() else {
        return false;
    };
    let operation_ok = object
        .get("operationId")
        .is_some_and(|value| is_string_min_max(value, 1, 512));
    let after_fence_ok = object
        .get("afterFence")
        .filter(|value| is_nonneg_safe_integer(value))
        .and_then(Value::as_i64)
        .is_some_and(|fence| fence <= runtime_fence);
    let cleared_ok = object.get("clearedAt").is_some_and(is_nonneg_safe_integer);
    operation_ok && after_fence_ok && cleared_ok
}

fn validate_conversation_command(value: &Value) -> bool {
    let Some(object) = value.as_object() else {
        return false;
    };
    let command_ok = object
        .get("command")
        .and_then(Value::as_str)
        .is_some_and(|command| matches!(command, "clear" | "compact"));
    let state_ok = object
        .get("state")
        .and_then(Value::as_str)
        .is_some_and(|state| matches!(state, "completed" | "unknown"));
    let replacement_ok = match object.get("replacementSessionId") {
        None => true,
        Some(value) => value.as_str().is_some_and(|text| {
            let bytes = text.as_bytes();
            (8..=128).contains(&bytes.len())
                && bytes
                    .iter()
                    .all(|byte| byte.is_ascii_alphanumeric() || *byte == b'_' || *byte == b'-')
        }),
    };
    let error_ok = object
        .get("error")
        .is_none_or(|value| value.as_str().is_some_and(|text| js_len(text) <= 4096));
    let phase_ok = object
        .get("phase")
        .and_then(Value::as_str)
        .is_some_and(|phase| matches!(phase, "prepared" | "committed"));
    let runtime_fence_ok = match object.get("runtimeFence") {
        None => true,
        Some(value) => is_nonneg_safe_integer(value),
    };
    let operation_ok = object
        .get("operationId")
        .is_some_and(|value| is_string_min_max(value, 1, 512));
    let caller_ok = object
        .get("callerKey")
        .is_some_and(|value| is_string_min_max(value, 1, 512));
    command_ok
        && state_ok
        && replacement_ok
        && error_ok
        && phase_ok
        && runtime_fence_ok
        && operation_ok
        && caller_ok
}

/// Mirrors the optional record fields validated by TS `isPersistedAgentSessionObservationRecord`.
pub(crate) fn validate_optional_record_fields(
    value: &Value,
    provider: &str,
    runtime_fence: i64,
) -> bool {
    let Some(object) = value.as_object() else {
        return false;
    };
    validate_cc_switch_fields(object, provider)
        && validate_simple_object_fields(object)
        && match object.get("rewind") {
            None => true,
            Some(rewind) => validate_rewind(rewind),
        }
        && match object.get("providerContextBoundary") {
            None => true,
            Some(boundary) => validate_provider_context_boundary(boundary, runtime_fence),
        }
        && match object.get("conversationCommand") {
            None => true,
            Some(command) => validate_conversation_command(command),
        }
}

