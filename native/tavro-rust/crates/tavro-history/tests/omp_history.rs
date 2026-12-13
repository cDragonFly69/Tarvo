use serde_json::{Value, json};
use std::io::Cursor;
use tavro_history::serve_omp_history;

fn run_omp_protocol(input: &[u8]) -> Vec<Value> {
    let mut output = Vec::new();
    serve_omp_history(Cursor::new(input), &mut output).expect("omp protocol ok");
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
fn decodes_omp_records_with_advisor_executions_usage_and_images() {
    // 1x1 PNG header (IHDR width=1, height=1)
    let tiny_png_b64 = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";
    // Oversized PNG header (IHDR width=40000, height=1 > 32768 max dimension)
    let huge_png_b64 = "iVBORw0KGgoAAAANSUhEUgAAnEAAAAABCAQAAAC1HAwCAAAA";

    let lines = [
        json!({
            "type": "compaction",
            "id": "cmp1",
            "timestamp": "2026-12-13T01:00:00.000Z"
        })
        .to_string(),
        json!({
            "type": "custom_message",
            "id": "adv1",
            "customType": "advisor",
            "display": true,
            "content": "<advisory>ignored</advisory>",
            "details": {
                "notes": [
                    { "advisor": "Reviewer", "severity": "concern", "note": "check callers" },
                    { "note": "plain note" }
                ]
            }
        })
        .to_string(),
        json!({
            "type": "custom_message",
            "id": "hidden",
            "display": false,
            "content": "should not appear"
        })
        .to_string(),
        json!({
            "type": "message",
            "id": "u1",
            "timestamp": 1765587600,
            "message": {
                "role": "user",
                "content": [
                    { "type": "text", "text": "  inspect screenshot  " },
                    { "type": "image", "mimeType": "image/png", "data": tiny_png_b64 },
                    { "type": "image", "mimeType": "image/png", "data": huge_png_b64 },
                    { "type": "image", "mimeType": "image/png", "data": "blob:http://localhost/x" }
                ]
            }
        })
        .to_string(),
        json!({
            "type": "message",
            "id": "a1",
            "message": {
                "role": "assistant",
                "model": "claude-sonnet-4",
                "provider": "anthropic",
                "usage": { "input": 100, "cacheWrite": 20, "cacheRead": 5, "output": 40 },
                "content": [
                    { "type": "thinking", "thinking": "plan first" },
                    { "type": "toolCall", "name": "read", "arguments": { "path": "a.rs" } }
                ]
            }
        })
        .to_string(),
        json!({
            "type": "message",
            "id": "tr1",
            "message": {
                "role": "toolResult",
                "isError": true,
                "content": [{ "text": "boom" }]
            }
        })
        .to_string(),
        json!({
            "type": "message",
            "id": "bash1",
            "message": {
                "role": "bashExecution",
                "command": "  echo hi  ",
                "output": "hi\n",
                "cancelled": true
            }
        })
        .to_string(),
        json!({
            "type": "message",
            "id": "fm1",
            "message": {
                "role": "fileMention",
                "files": [{ "path": "src/main.rs" }, { "path": "README.md" }]
            }
        })
        .to_string(),
        json!({
            "type": "message",
            "id": "aborted1",
            "message": {
                "role": "assistant",
                "stopReason": "aborted",
                "usage": { "input": 999, "output": 10 },
                "content": []
            }
        })
        .to_string(),
        json!({
            "type": "message",
            "message": {
                "role": "user",
                "content": "no explicit id"
            }
        })
        .to_string(),
    ]
    .join("\n")
        + "\n";

    let mut input = Vec::new();
    input.extend_from_slice(
        b"@omp_start {\"filePath\":\"/tmp/omp.jsonl\",\"emitLine\":false}\n",
    );
    push_chunk(&mut input, "@omp_chunk", lines.as_bytes());
    input.extend_from_slice(b"@omp_end\n");

    let resps = run_omp_protocol(&input);
    assert_eq!(resps[0]["kind"], "ompBatch");
    let events = resps[0]["events"].as_array().unwrap();
    assert_eq!(events.len(), 9);

    assert_eq!(events[0]["message"]["id"], "cmp1");
    assert_eq!(events[0]["message"]["blocks"][0]["presentation"], "compaction");

    assert_eq!(events[1]["message"]["id"], "adv1");
    assert_eq!(events[1]["message"]["blocks"][0]["presentation"], "advisor");
    assert_eq!(
        events[1]["message"]["blocks"][0]["text"],
        "Reviewer (concern): check callers\nAdvisor: plain note"
    );

    assert_eq!(events[2]["message"]["id"], "u1");
    assert_eq!(events[2]["message"]["timestamp"], 1765587600000i64);
    let u1_blocks = events[2]["message"]["blocks"].as_array().unwrap();
    assert_eq!(u1_blocks.len(), 2);
    assert_eq!(u1_blocks[0]["text"], "inspect screenshot");
    assert_eq!(
        u1_blocks[1]["url"],
        format!("data:image/png;base64,{tiny_png_b64}")
    );

    assert_eq!(events[3]["message"]["id"], "a1");
    assert_eq!(events[3]["message"]["model"], "claude-sonnet-4");
    assert_eq!(events[3]["message"]["provider"], "anthropic");
    assert_eq!(events[3]["message"]["usage"]["inputTokens"], 100);
    assert_eq!(events[3]["message"]["usage"]["cacheCreationInputTokens"], 20);
    assert_eq!(events[3]["message"]["usage"]["cacheReadInputTokens"], 5);
    assert_eq!(events[3]["message"]["usage"]["outputTokens"], 40);

    assert_eq!(events[4]["message"]["role"], "tool");
    assert_eq!(events[4]["message"]["blocks"][0]["isError"], true);
    assert_eq!(events[4]["message"]["blocks"][0]["output"], "boom");

    assert_eq!(events[5]["message"]["role"], "tool");
    assert_eq!(events[5]["message"]["blocks"][0]["name"], "bash");
    assert_eq!(events[5]["message"]["blocks"][0]["input"], "  echo hi  ");
    assert_eq!(events[5]["message"]["blocks"][1]["isError"], true);

    assert_eq!(events[6]["message"]["role"], "system");
    assert_eq!(
        events[6]["message"]["blocks"][0]["text"],
        "@src/main.rs\n@README.md"
    );

    assert_eq!(events[7]["message"]["role"], "system");
    assert_eq!(
        events[7]["message"]["blocks"][0]["text"],
        "Conversation interrupted"
    );
    assert!(events[7]["message"].get("usage").is_none());

    let fallback_id = events[8]["message"]["id"].as_str().unwrap();
    assert!(fallback_id.starts_with("/tmp/omp.jsonl:"));
    assert_eq!(fallback_id.len(), "/tmp/omp.jsonl:".len() + 16);

    assert_eq!(resps[2]["kind"], "ompHistoryDone");
    assert_eq!(resps[2]["totalBytes"], lines.len() as u64);
}
