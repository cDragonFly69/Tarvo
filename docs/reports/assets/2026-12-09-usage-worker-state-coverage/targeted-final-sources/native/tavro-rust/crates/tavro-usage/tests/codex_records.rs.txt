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
