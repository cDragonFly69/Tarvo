use serde_json::{Value, json};
use std::io::Cursor;
use tavro_history::serve_antigravity_history;

fn run_antigravity_protocol(input: &[u8]) -> Vec<Value> {
    let mut output = Vec::new();
    serve_antigravity_history(Cursor::new(input), &mut output).expect("antigravity protocol ok");
    String::from_utf8(output)
        .expect("utf8")
        .lines()
        .map(|l| serde_json::from_str(l).expect("json"))
        .collect()
}

fn push_chunk(buf: &mut Vec<u8>, cmd: &str, data: &[u8]) {
    buf.extend_from_slice(format!("{cmd} {}\n", data.len()).as_bytes());
    buf.extend_from_slice(data);
}

#[test]
fn decodes_antigravity_steps_and_ignores_non_conversation_records() {
    let lines = [
        json!({
            "step_index": 0,
            "source": "USER_EXPLICIT",
            "type": "USER_INPUT",
            "created_at": "2026-12-13T03:00:00.000Z",
            "content": "preamble\n<USER_REQUEST>\n  build the crate  \n</USER_REQUEST>\ntrailing"
        })
        .to_string(),
        json!({
            "step_index": "1",
            "source": "MODEL",
            "type": "PLANNER_RESPONSE",
            "model": "gemini-2.5-pro",
            "created_at": "2026-12-13T03:00:01.500Z",
            "content": "Built successfully."
        })
        .to_string(),
        json!({
            "step_index": 2,
            "source": "TOOL",
            "type": "TOOL_RESULT",
            "content": "ignored tool output"
        })
        .to_string(),
        json!({
            "step_index": -3,
            "source": "USER",
            "type": "REQUEST",
            "content": "invalid negative step"
        })
        .to_string(),
        json!({
            "step_index": "4",
            "source": "USER",
            "type": "REQUEST",
            "content": "plain request without tags"
        })
        .to_string(),
    ]
    .join("\n")
        + "\n";

    let mut input = Vec::new();
    input.extend_from_slice(b"@antigravity_start {\"emitLine\":false}\n");
    push_chunk(&mut input, "@antigravity_chunk", lines.as_bytes());
    input.extend_from_slice(b"@antigravity_end\n");

    let resps = run_antigravity_protocol(&input);
    assert_eq!(resps[0]["kind"], "antigravityBatch");
    let events = resps[0]["events"].as_array().unwrap();
    assert_eq!(events.len(), 3);

    assert_eq!(events[0]["recordId"], "step:0");
    assert_eq!(events[0]["message"]["id"], "step:0");
    assert_eq!(events[0]["message"]["role"], "user");
    assert_eq!(events[0]["message"]["blocks"][0]["text"], "build the crate");
    assert_eq!(events[0]["message"]["timestamp"], 1797130800000i64);

    assert_eq!(events[1]["recordId"], "step:1");
    assert_eq!(events[1]["message"]["role"], "assistant");
    assert_eq!(events[1]["message"]["model"], "gemini-2.5-pro");
    assert_eq!(events[1]["message"]["blocks"][0]["text"], "Built successfully.");

    assert_eq!(events[2]["recordId"], "step:4");
    assert_eq!(events[2]["message"]["role"], "user");
    assert_eq!(
        events[2]["message"]["blocks"][0]["text"],
        "plain request without tags"
    );

    assert_eq!(resps[2]["kind"], "antigravityHistoryDone");
    assert_eq!(resps[2]["totalBytes"], lines.len() as u64);
}
