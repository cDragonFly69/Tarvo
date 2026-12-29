use serde_json::Value;
use tavro_usage::{MuseContext, parse_muse_record};

fn compare(actual: &Value, expected: &Value, path: &str) {
    match (actual, expected) {
        (Value::Number(a), Value::Number(b)) => assert_eq!(a.as_f64(), b.as_f64(), "{path}"),
        (Value::Object(a), Value::Object(b)) => {
            assert_eq!(a.len(), b.len(), "{path}");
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
fn retained_frames_and_context_match_frozen_typescript_output() {
    let fixture: Value = serde_json::from_str(include_str!("fixtures/muse-records.json")).unwrap();
    let mut context: MuseContext = serde_json::from_value(fixture["initial"].clone()).unwrap();
    for (index, step) in fixture["steps"].as_array().unwrap().iter().enumerate() {
        let events =
            parse_muse_record(step["line"].as_str().unwrap().as_bytes(), &mut context).unwrap();
        compare(
            &serde_json::to_value(events).unwrap(),
            &step["events"],
            &format!("step {index}"),
        );
        compare(
            &serde_json::to_value(&context).unwrap(),
            &step["context"],
            &format!("context {index}"),
        );
    }
}

#[test]
fn small_retained_frames_cannot_amplify_context_into_unbounded_events() {
    let mut context = MuseContext {
        session_id: "synthetic".into(),
        cwd: None,
        current_model: Some("x".repeat(8192)),
    };
    let child = serde_json::json!({"record_json": {
        "payload_type":"runtime.session", "recorded_at":1796601600000000_i64,
        "payload":{"event":{"kind":"model_completed","usage":{"input_tokens":1}}}
    }});
    let frame = serde_json::to_vec(&serde_json::json!({"children":vec![child; 2100]})).unwrap();
    assert!(frame.len() < 1024 * 1024);
    let error = parse_muse_record(&frame, &mut context).unwrap_err();
    assert!(error.to_string().contains("16 MiB decoded-event limit"));
}
