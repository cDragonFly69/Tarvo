use crate::menu_tray::{MenuTrayRequest, handle_menu_tray_request};
use crate::notification_policy::{
    NotificationPolicyRequest, handle_notification_policy_request,
};
use crate::window_bounds::{WindowBoundsRequest, handle_window_bounds_request};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use std::io::{BufRead, Read, Write};

pub const STARTUP_HANDSHAKE_MAX_REQUEST_BYTES: usize = 1024 * 1024;
pub const STARTUP_HANDSHAKE_MAX_OPS: usize = 16;

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct StartupHandshakeBatch {
    #[serde(default)]
    requests: Vec<StartupHandshakeOp>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct StartupHandshakeOp {
    id: String,
    command: String,
    #[serde(default)]
    payload: Value,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct StartupHandshakeResult {
    id: String,
    command: String,
    ok: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    response: Option<Value>,
    #[serde(skip_serializing_if = "Option::is_none")]
    error: Option<String>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct StartupHandshakeResponse {
    ok: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    error: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    results: Option<Vec<StartupHandshakeResult>>,
}

impl StartupHandshakeResult {
    fn failed(id: String, command: String, error: impl Into<String>) -> Self {
        Self {
            id,
            command,
            ok: false,
            response: None,
            error: Some(error.into()),
        }
    }
}

fn dispatch_op(op: StartupHandshakeOp) -> StartupHandshakeResult {
    let StartupHandshakeOp {
        id,
        command,
        payload,
    } = op;
    let evaluated: Result<Value, String> = match command.as_str() {
        "window-bounds" => serde_json::from_value::<WindowBoundsRequest>(payload)
            .map(handle_window_bounds_request)
            .map_err(|error| format!("invalid window-bounds payload: {error}"))
            .and_then(|response| {
                serde_json::to_value(response)
                    .map_err(|error| format!("serialize window-bounds response: {error}"))
            }),
        "menu-tray" => serde_json::from_value::<MenuTrayRequest>(payload)
            .map(handle_menu_tray_request)
            .map_err(|error| format!("invalid menu-tray payload: {error}"))
            .and_then(|response| {
                serde_json::to_value(response)
                    .map_err(|error| format!("serialize menu-tray response: {error}"))
            }),
        "notification-policy" => serde_json::from_value::<NotificationPolicyRequest>(payload)
            .map(handle_notification_policy_request)
            .map_err(|error| format!("invalid notification-policy payload: {error}"))
            .and_then(|response| {
                serde_json::to_value(response)
                    .map_err(|error| format!("serialize notification-policy response: {error}"))
            }),
        other => Err(format!("unsupported startup handshake command: {other}")),
    };
    match evaluated {
        Ok(response) => {
            let nested_ok = response
                .get("ok")
                .and_then(Value::as_bool)
                .unwrap_or(true);
            if nested_ok {
                StartupHandshakeResult {
                    id,
                    command,
                    ok: true,
                    response: Some(response),
                    error: None,
                }
            } else {
                let error = response
                    .get("error")
                    .and_then(Value::as_str)
                    .unwrap_or("command failed")
                    .to_string();
                StartupHandshakeResult::failed(id, command, error)
            }
        }
        Err(error) => StartupHandshakeResult::failed(id, command, error),
    }
}

fn handle_batch_line(line: &str) -> StartupHandshakeResponse {
    let batch = match serde_json::from_str::<StartupHandshakeBatch>(line) {
        Ok(batch) => batch,
        Err(error) => {
            return StartupHandshakeResponse {
                ok: false,
                error: Some(format!("invalid startup handshake request: {error}")),
                results: None,
            };
        }
    };
    if batch.requests.is_empty() {
        return StartupHandshakeResponse {
            ok: false,
            error: Some("startup handshake requires at least one request".to_string()),
            results: None,
        };
    }
    if batch.requests.len() > STARTUP_HANDSHAKE_MAX_OPS {
        return StartupHandshakeResponse {
            ok: false,
            error: Some(format!(
                "startup handshake accepts at most {STARTUP_HANDSHAKE_MAX_OPS} requests"
            )),
            results: None,
        };
    }
    let results = batch.requests.into_iter().map(dispatch_op).collect();
    StartupHandshakeResponse {
        ok: true,
        error: None,
        results: Some(results),
    }
}

/// One-shot or NDJSON batch dispatcher that evaluates desktop startup queries in a single process.
pub fn serve_startup_handshake<R: BufRead, W: Write>(
    mut input: R,
    mut output: W,
) -> std::io::Result<()> {
    let mut buffer = Vec::new();
    loop {
        buffer.clear();
        let read = (&mut input)
            .take((STARTUP_HANDSHAKE_MAX_REQUEST_BYTES + 1) as u64)
            .read_until(b'\n', &mut buffer)?;
        if read == 0 {
            return Ok(());
        }
        if read > STARTUP_HANDSHAKE_MAX_REQUEST_BYTES || !buffer.ends_with(b"\n") {
            let response = StartupHandshakeResponse {
                ok: false,
                error: Some("startup handshake request exceeded limit or lacked newline".to_string()),
                results: None,
            };
            serde_json::to_writer(&mut output, &response)?;
            output.write_all(b"\n")?;
            output.flush()?;
            return Ok(());
        }
        let line = match std::str::from_utf8(&buffer) {
            Ok(text) => text.trim(),
            Err(_) => {
                let response = StartupHandshakeResponse {
                    ok: false,
                    error: Some("invalid UTF-8 startup handshake request".to_string()),
                    results: None,
                };
                serde_json::to_writer(&mut output, &response)?;
                output.write_all(b"\n")?;
                output.flush()?;
                continue;
            }
        };
        if line.is_empty() {
            continue;
        }
        let response = handle_batch_line(line);
        serde_json::to_writer(&mut output, &response)?;
        output.write_all(b"\n")?;
        output.flush()?;
    }
}

/// Evaluate one JSON request line, exposed for tests and direct callers.
pub fn evaluate_startup_handshake_line(line: &str) -> Value {
    serde_json::to_value(handle_batch_line(line.trim())).unwrap_or_else(|_| {
        json!({"ok": false, "error": "failed to serialize startup handshake response"})
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::menu_tray::evaluate_menu_state;
    use crate::window_bounds::{DisplayWorkArea, WindowRect, rect_has_visible_area_on_any_display};
    use serde_json::json;

    #[test]
    fn batch_matches_standalone_window_and_menu_handlers() {
        let display = DisplayWorkArea {
            x: 0.0,
            y: 0.0,
            width: 1440.0,
            height: 900.0,
        };
        let rect = WindowRect {
            x: 100.0,
            y: 100.0,
            width: 900.0,
            height: 600.0,
        };
        let menu_input = json!({
            "platform": "darwin",
            "appUpdatesEnabled": true,
            "publisherServicesEnabled": true,
            "hasQuitHandler": false,
            "hasQuitAndStopAllSessions": true
        });
        let batch = json!({
            "requests": [
                {
                    "id": "window",
                    "command": "window-bounds",
                    "payload": {
                        "op": "has_visible_area",
                        "rect": rect,
                        "minVisibleWidth": 200.0,
                        "minVisibleHeight": 100.0,
                        "displays": [display]
                    }
                },
                {
                    "id": "menu",
                    "command": "menu-tray",
                    "payload": { "op": "evaluate_menu_state", "input": menu_input }
                }
            ]
        });
        let result = evaluate_startup_handshake_line(&batch.to_string());
        assert_eq!(result["ok"], true);
        let results = result["results"].as_array().expect("results");
        assert_eq!(results.len(), 2);
        assert_eq!(results[0]["ok"], true);
        let visible = rect_has_visible_area_on_any_display(&rect, 200.0, 100.0, &[display]);
        assert_eq!(results[0]["response"]["visible"], visible);
        assert_eq!(results[0]["response"]["ok"], true);
        let expected_menu = serde_json::to_value(evaluate_menu_state(
            &serde_json::from_value(menu_input).expect("menu input"),
        ))
        .expect("menu json");
        assert_eq!(results[1]["response"]["menuState"], expected_menu);
    }

    #[test]
    fn rejects_unknown_commands_and_oversized_batches_without_panicking() {
        let unknown = evaluate_startup_handshake_line(
            &json!({"requests":[{"id":"x","command":"unknown","payload":{}}]}).to_string(),
        );
        assert_eq!(unknown["ok"], true);
        assert_eq!(unknown["results"][0]["ok"], false);
        let too_many: Vec<Value> = (0..=STARTUP_HANDSHAKE_MAX_OPS)
            .map(|index| json!({"id": format!("op-{index}"), "command": "menu-tray", "payload": {}}))
            .collect();
        let rejected =
            evaluate_startup_handshake_line(&json!({"requests": too_many}).to_string());
        assert_eq!(rejected["ok"], false);
        let malformed = evaluate_startup_handshake_line("{not json");
        assert_eq!(malformed["ok"], false);
    }
}
