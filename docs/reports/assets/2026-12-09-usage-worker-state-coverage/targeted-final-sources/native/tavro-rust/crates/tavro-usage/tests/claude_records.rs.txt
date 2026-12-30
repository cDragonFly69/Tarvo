use serde_json::Value;
use std::io::BufReader;
use tavro_usage::parse_claude_records;

fn canonical(value: &mut Value) {
    match value {
        Value::Number(n) => *n = serde_json::Number::from_f64(n.as_f64().unwrap()).unwrap(),
        Value::Array(items) => items.iter_mut().for_each(canonical),
        Value::Object(fields) => fields.values_mut().for_each(canonical),
        _ => {}
    }
}

#[test]
fn streamed_turns_match_frozen_typescript_across_read_boundaries() {
    let fixture: Value =
        serde_json::from_str(include_str!("fixtures/claude-records.json")).unwrap();
    for case in fixture["cases"].as_array().unwrap() {
        let lines = case["lines"].as_array().unwrap();
        let mut input = lines
            .iter()
            .map(|v| v.as_str().unwrap())
            .collect::<Vec<_>>()
            .join("\r\n");
        if case["partialTail"] == false {
            input.push_str("\r\n");
        }
        for capacity in [1, 3, 64, 65536] {
            let parsed = parse_claude_records(
                BufReader::with_capacity(capacity, input.as_bytes()),
                "fallback",
            )
            .unwrap();
            assert_eq!(parsed.line_count, lines.len());
            assert_eq!(parsed.bytes_read, input.len());
            assert_eq!(parsed.parsed_bytes, input.rfind('\n').map_or(0, |n| n + 1));
            assert_eq!(
                parsed.committed_line_count,
                lines.len() - usize::from(case["partialTail"] == true)
            );
            let mut actual = serde_json::json!({"turns":parsed.turns, "partialTailProducedTurn":parsed.partial_tail_produced_turn});
            let mut expected = case["expected"].clone();
            canonical(&mut actual);
            canonical(&mut expected);
            assert_eq!(actual, expected, "{} / capacity {capacity}", case["name"]);
        }
    }
}

#[test]
fn typed_corruption_overflow_and_oversized_input_fail_without_results() {
    for input in [
        "{\"type\":\"assistant\",\"timestamp\":\"t\",\"message\":{\"usage\":{\"input_tokens\":\"10\"}}}\n".into(),
        "{\"type\":\"assistant\",\"timestamp\":\"t\",\"message\":{\"usage\":{\"input_tokens\":1e308,\"output_tokens\":1e308}}}\n".into(),
        "{\"type\":\"assistant\",\"timestamp\":\"t\",\"message\":{\"usage\":true}}\n".into(),
        "x".repeat(8 * 1024 * 1024 + 1),
    ] {
        assert!(parse_claude_records(input.as_bytes(), "fallback").is_err());
    }
}
