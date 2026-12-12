use serde_json::Value;
use std::io::Cursor;
use tavro_history::serve_claude_history;

fn run_claude_protocol(input: &[u8]) -> Vec<Value> {
    let mut output = Vec::new();
    serve_claude_history(Cursor::new(input), &mut output).expect("claude protocol ok");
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
fn decodes_claude_chat_and_import_records_with_exact_offsets() {
    let lines = [
        serde_json::json!({
            "type": "user",
            "uuid": "u1",
            "timestamp": "2026-12-12T10:00:00.000Z",
            "message": { "role": "user", "content": "<pasted_content>\nhello\n</pasted_content>" }
        })
        .to_string(),
        serde_json::json!({
            "type": "assistant",
            "uuid": "a1",
            "timestamp": "2026-12-12T10:00:01.000Z",
            "message": {
                "role": "assistant",
                "content": [{ "type": "thinking", "thinking": "hmm" }]
            }
        })
        .to_string(),
        serde_json::json!({
            "type": "user",
            "uuid": "tn1",
            "origin": { "kind": "task-notification" },
            "timestamp": "2026-12-12T10:00:02.000Z",
            "message": { "role": "user", "content": "done" }
        })
        .to_string(),
        serde_json::json!({
            "type": "user",
            "uuid": "sh1",
            "isMeta": true,
            "message": { "role": "user", "content": "Stop hook feedback:\n[cmd]: fix lint" }
        })
        .to_string(),
    ]
    .join("\n")
        + "\n";

    let mut input = Vec::new();
    input.extend_from_slice(
        b"@claude_start {\"mode\":\"chat\",\"filePath\":\"/tmp/c.jsonl\",\"emitLine\":false}\n",
    );
    push_chunk(&mut input, "@claude_chunk", lines.as_bytes());
    input.extend_from_slice(b"@claude_end\n");

    let resps = run_claude_protocol(&input);
    assert_eq!(resps[0]["kind"], "claudeBatch");
    let events = resps[0]["events"].as_array().unwrap();
    assert_eq!(events.len(), 4);
    assert_eq!(events[0]["message"]["role"], "user");
    assert_eq!(events[0]["message"]["blocks"][0]["text"], "hello");
    assert_eq!(events[1]["message"]["role"], "reasoning");
    assert_eq!(events[2]["message"]["role"], "system");
    assert_eq!(
        events[2]["message"]["blocks"][0]["presentation"],
        "provider-turn-start"
    );
    assert_eq!(events[3]["message"]["role"], "system");
    assert_eq!(
        events[3]["message"]["blocks"][0]["presentation"],
        "hook-sent-back"
    );
    assert_eq!(
        events[3]["message"]["blocks"][0]["text"],
        "Stop hook feedback: fix lint"
    );
    assert_eq!(resps[2]["kind"], "claudeHistoryDone");
    assert_eq!(resps[2]["totalBytes"], lines.len() as u64);
}
