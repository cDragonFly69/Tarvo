use serde_json::{Value, json};
use std::io::BufReader;
use tavro_usage::project_claude_input;

fn record() -> String {
    json!({"type":"assistant", "sessionId":"s", "timestamp":"2026-12-07T00:00:00Z",
        "message":{"id":"m", "usage":{"input_tokens":1.5, "output_tokens":0.1}}})
    .to_string()
}

fn context() -> Value {
    json!({"previous":null, "claimed":[true],
        "timestamps":[["2026-12-07T00:00:00Z","2026-12-07",true]],
        "locations":[[null,"unscoped","Unknown location",null,null]],
        "thresholds":[[null,null]]})
}

fn framed(raw: &str, context: &Value) -> Vec<u8> {
    let encoded = serde_json::to_vec(context).unwrap();
    let mut bytes = format!("{raw}@prepare\n@project {}\n", encoded.len()).into_bytes();
    bytes.extend(encoded);
    bytes
}

#[test]
fn pinned_byte_boundary_preserves_tail_and_never_parses_control_as_usage() {
    let raw = record();
    for capacity in [1, 3, 65536] {
        let bytes = framed(&raw, &context());
        let mut output = Vec::new();
        let result = project_claude_input(
            BufReader::with_capacity(capacity, bytes.as_slice()),
            &mut output,
            raw.len() as u64,
            "fallback",
            "en-US",
        )
        .unwrap();
        let metadata: Value = serde_json::from_slice(&output).unwrap();
        assert_eq!(metadata["partialTailProducedTurn"], true);
        assert_eq!(metadata["parsedBytes"], 0);
        assert_eq!(metadata["bytesRead"], raw.len());
        assert!(metadata.get("turns").is_none());
        let result = serde_json::to_value(result).unwrap();
        assert_eq!(result["ownedDedupeKeys"], json!(["msg:m"]));
        assert_eq!(result["sessions"][0]["totalInputTokens"], 1.5);
        assert_eq!(result["sessions"][0]["turnCount"], 1);
        assert_eq!(
            result["ownedTokenMaxima"][0],
            json!([1.5, 0.1, 0.0, 0.0, 0.0, 0])
        );
    }
}

#[test]
fn incomplete_or_conflicting_protocol_cannot_publish_a_projection() {
    let raw = record();
    let mut invalid = Vec::new();
    let mut missing_claim = context();
    missing_claim["claimed"] = json!([]);
    invalid.push(framed(&raw, &missing_claim));
    let mut duplicate = context();
    duplicate["timestamps"].as_array_mut().unwrap().push(json!([
        "2026-12-07T00:00:00Z",
        null,
        false
    ]));
    invalid.push(framed(&raw, &duplicate));
    let mut missing_route = context();
    missing_route["locations"] = json!([]);
    invalid.push(framed(&raw, &missing_route));
    invalid.push(format!("{raw}@prepare\n@project 268435457\n").into_bytes());
    let mut truncated = framed(&raw, &context());
    truncated.pop();
    invalid.push(truncated);
    let mut extra = framed(&raw, &context());
    extra.extend(b"unexpected");
    invalid.push(extra);
    invalid.push(raw.as_bytes().to_vec());
    for bytes in invalid {
        assert!(
            project_claude_input(
                bytes.as_slice(),
                Vec::new(),
                raw.len() as u64,
                "fallback",
                "en-US"
            )
            .is_err()
        );
    }
}
