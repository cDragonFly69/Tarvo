use serde_json::{Value, json};
use std::io::Cursor;
use tavro_history::serve_grok_history;

fn run_grok_protocol(input: &[u8]) -> Vec<Value> {
    let mut output = Vec::new();
    serve_grok_history(Cursor::new(input), &mut output).expect("grok protocol ok");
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
fn decodes_grok_records_filtering_bootstrap_and_splitting_pasted_images() {
    let lines = [
        json!({
            "type": "user",
            "id": "boot",
            "content": "<user_info>os: mac</user_info>\n<git_status>clean</git_status>\n<rules>be brief</rules>"
        })
        .to_string(),
        json!({
            "type": "user",
            "id": "syn",
            "synthetic_reason": "reminder",
            "content": "ping"
        })
        .to_string(),
        json!({
            "type": "user",
            "id": "u1",
            "timestamp": "2026-12-13T02:00:00.000Z",
            "content": "<user_query>/tmp/tavro-paste-123-abc.png check this bug</user_query>"
        })
        .to_string(),
        json!({
            "type": "reasoning",
            "id": "r1",
            "summary": [{ "text": "step 1" }, { "summary_text": "step 2" }]
        })
        .to_string(),
        json!({
            "type": "assistant",
            "id": "a1",
            "content": "Running tool",
            "tool_calls": [
                { "name": "bash", "arguments": "{\"cmd\":\"ls\"}" },
                { "tool": "raw", "arguments": "not-json" }
            ]
        })
        .to_string(),
        json!({
            "type": "backend_tool_call",
            "id": "bt1",
            "kind": { "tool_type": "web_search", "q": "rust" }
        })
        .to_string(),
        json!({
            "type": "tool_result",
            "id": "tr1",
            "output": "ok",
            "is_error": true
        })
        .to_string(),
    ]
    .join("\n")
        + "\n";

    let mut input = Vec::new();
    input.extend_from_slice(
        b"@grok_start {\"filePath\":\"/tmp/grok.jsonl\",\"emitLine\":false}\n",
    );
    push_chunk(&mut input, "@grok_chunk", lines.as_bytes());
    input.extend_from_slice(b"@grok_end\n");

    let resps = run_grok_protocol(&input);
    assert_eq!(resps[0]["kind"], "grokBatch");
    let events = resps[0]["events"].as_array().unwrap();
    assert_eq!(events.len(), 5);

    assert_eq!(events[0]["message"]["role"], "user");
    assert!(
        events[0]["message"]["id"]
            .as_str()
            .unwrap()
            .ends_with(":u1")
    );
    let u1_blocks = events[0]["message"]["blocks"].as_array().unwrap();
    assert_eq!(u1_blocks.len(), 2);
    assert_eq!(u1_blocks[0]["type"], "image-ref");
    assert_eq!(u1_blocks[0]["path"], "/tmp/tavro-paste-123-abc.png");
    assert_eq!(u1_blocks[1]["type"], "text");
    assert_eq!(u1_blocks[1]["text"], "check this bug");

    assert_eq!(events[1]["message"]["role"], "reasoning");
    assert_eq!(events[1]["message"]["blocks"][0]["text"], "step 1\nstep 2");

    assert_eq!(events[2]["message"]["role"], "assistant");
    let a1_blocks = events[2]["message"]["blocks"].as_array().unwrap();
    assert_eq!(a1_blocks.len(), 3);
    assert_eq!(a1_blocks[1]["name"], "bash");
    assert_eq!(a1_blocks[1]["input"]["cmd"], "ls");
    assert_eq!(a1_blocks[2]["name"], "raw");
    assert_eq!(a1_blocks[2]["input"], "not-json");

    assert_eq!(events[3]["message"]["role"], "assistant");
    assert_eq!(events[3]["message"]["blocks"][0]["name"], "web_search");
    assert_eq!(events[3]["message"]["blocks"][0]["input"]["q"], "rust");

    assert_eq!(events[4]["message"]["role"], "tool");
    assert_eq!(events[4]["message"]["blocks"][0]["output"], "ok");
    assert_eq!(events[4]["message"]["blocks"][0]["isError"], true);

    assert_eq!(resps[2]["kind"], "grokHistoryDone");
    assert_eq!(resps[2]["totalBytes"], lines.len() as u64);
}
