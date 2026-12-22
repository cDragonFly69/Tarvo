use serde_json::{Value, json};
use std::io::Cursor;
use tavro_usage::{CodexContext, Projection, Provider, aggregate_raw_records, parse_codex_record};

fn compare(actual: &Value, expected: &Value, path: &str) {
    match (actual, expected) {
        (Value::Number(a), Value::Number(b)) => assert_eq!(a.as_f64(), b.as_f64(), "{path}"),
        (Value::Object(a), Value::Object(b)) => {
            assert_eq!(a.len(), b.len(), "{path}: keys {a:?} != {b:?}");
            for (key, value) in b {
                compare(&a[key], value, &format!("{path}.{key}"));
            }
        }
        (Value::Array(a), Value::Array(b)) => {
            assert_eq!(a.len(), b.len(), "{path}");
            for (index, (a, b)) in a.iter().zip(b).enumerate() {
                compare(a, b, &format!("{path}[{index}]"));
            }
        }
        _ => assert_eq!(actual, expected, "{path}"),
    }
}

#[test]
fn raw_records_match_frozen_typescript_events_and_every_context_transition() {
    let cases: Value = serde_json::from_str(include_str!("fixtures/codex-records.json")).unwrap();
    for case in cases.as_array().unwrap() {
        let mut context: CodexContext = serde_json::from_value(case["initial"].clone()).unwrap();
        for (index, step) in case["steps"].as_array().unwrap().iter().enumerate() {
            let label = format!("{} step {index}", case["name"]);
            let event = parse_codex_record(step["line"].as_str().unwrap().as_bytes(), &mut context);
            compare(
                &serde_json::to_value(event).unwrap(),
                &step["event"],
                &label,
            );
            compare(
                &serde_json::to_value(&context).unwrap(),
                &step["context"],
                &label,
            );
            // Every batch can resume from exactly the serialized checkpoint.
            context = serde_json::from_value(serde_json::to_value(&context).unwrap()).unwrap();
        }
    }
}

fn header(count: usize) -> String {
    format!(
        "@codex {}\n",
        json!({"context": {"sessionId":"a", "sessionCwd":null, "currentCwd":null,"currentModel":null,"previousTotals":null}, "count":count,"partialTail":false})
    )
}

#[test]
fn truncated_batches_and_reused_record_indices_cannot_return_success() {
    let row = "{\"type\":\"event_msg\",\"timestamp\":\"2026-12-07T00:00:00Z\",\"payload\":{\"type\":\"token_count\",\"info\":{\"last_token_usage\":{\"input_tokens\":3}}}}\n";
    let attribution = "@attribute {\"index\":0,\"day\":\"2026-12-07\",\"projectKey\":\"p\",\"projectLabel\":\"p\",\"repoId\":null,\"worktreeId\":null}\n";
    for input in [
        header(1),
        format!("{}{row}", header(2)),
        format!("{}{}", header(1), row.trim_end()),
        format!("{}{row}{attribution}{attribution}", header(1)),
    ] {
        assert!(
            aggregate_raw_records(
                Cursor::new(input),
                Vec::new(),
                Provider::Codex,
                Projection::Retained,
                0,
                "en-US"
            )
            .is_err()
        );
    }
}

#[test]
fn non_inclusive_cc_switch_cached_gt_input_is_never_clamped_and_fork_baseline_is_safe() {
    let mut ctx = CodexContext {
        session_id: "01a29c44-a8b8-7733-9db8-57accdff2907".into(),
        session_cwd: None,
        current_cwd: None,
        current_model: Some("gpt-6.3-astra".into()),
        current_turn_id: None,
        previous_totals: None,
        total_only_baseline_pending: None,
    };
    let meta = r#"{"type":"session_meta","timestamp":"2026-12-22T05:41:15Z","payload":{"id":"01a29c44-a8b8-7733-9db8-57accdff2907","forked_from_id":"01a29c34-1968-7df1-a326-63c4805a7749","model_provider":"tavro_cc_switch"}}"#;
    assert!(parse_codex_record(meta.as_bytes(), &mut ctx).is_none());

    // Exact 2026-12-22 CC Switch record #2: uncached input=18183, cached=76832, output=131, reasoning=36.
    let line = r#"{"type":"event_msg","timestamp":"2026-12-22T05:41:55Z","payload":{"type":"token_count","info":{"total_token_usage":{"input_tokens":1763232,"cached_input_tokens":1748917,"output_tokens":12012,"reasoning_output_tokens":909,"total_tokens":1775244},"last_token_usage":{"input_tokens":18183,"cached_input_tokens":76832,"output_tokens":131,"reasoning_output_tokens":36,"total_tokens":18314}}}}"#;
    let event = parse_codex_record(line.as_bytes(), &mut ctx).expect("parsed event");
    assert_eq!(event.tokens.input_tokens, 95_015.0);
    assert_eq!(event.tokens.cached_input_tokens, 76_832.0);
    assert_eq!(event.tokens.output_tokens, 131.0);
    assert_eq!(event.tokens.reasoning_output_tokens, 36.0);
    assert_eq!(event.tokens.total_tokens, 95_146.0);
}
