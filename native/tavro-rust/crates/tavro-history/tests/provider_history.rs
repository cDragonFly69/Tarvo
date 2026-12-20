use serde_json::Value;
use std::io::Cursor;
use tavro_history::serve_provider_history;

fn run_provider(provider: &str, chunks: &[&[u8]], max_record_bytes: Option<usize>) -> Vec<Value> {
    let mut input = Vec::new();
    let cfg = match max_record_bytes {
        Some(limit) => serde_json::json!({ "provider": provider, "maxRecordBytes": limit }),
        None => serde_json::json!({ "provider": provider }),
    };
    input.extend_from_slice(format!("@start {cfg}\n").as_bytes());
    for chunk in chunks {
        input.extend_from_slice(format!("@chunk {}\n", chunk.len()).as_bytes());
        input.extend_from_slice(chunk);
        input.push(b'\n');
    }
    input.extend_from_slice(b"@eof\n");

    let mut out = Vec::new();
    serve_provider_history(Cursor::new(input), &mut out).expect("serve_provider_history");
    let text = String::from_utf8(out).expect("utf8 output");
    text.lines()
        .map(|l| serde_json::from_str::<Value>(l).expect("json line"))
        .collect()
}

#[test]
fn claude_filters_noise_extracts_identity_and_tracks_conversation_and_metadata() {
    let l1 = r#"{"type":"progress","sessionId":"s1","cwd":"/work/a","data":"noise"}"#;
    let l2 = r#"{"type":"user","isMeta":true,"sessionId":"s1","uuid":"u-meta","message":{"role":"user","content":"caveat"}}"#;
    let l3 = r#"{"type":"user","uuid":"u-first","uuid":"u-real","sessionId":"s-orig","cwd":"/work/b","message":{"role":"user","content":"hello"}}"#;
    let l4 = r#"{"type":"system","subtype":"local_command","commandRun":{"command":"recap"},"uuid":"u-recap","content":"<local-command-stdout>ok</local-command-stdout>"}"#;
    let payload = format!("{l1}\n{l2}\n{l3}\n{l4}\n");

    let responses = run_provider("claude", &[payload.as_bytes()], None);
    let events: Vec<&Value> = responses
        .iter()
        .filter(|r| r["kind"] == "providerBatch")
        .flat_map(|r| r["events"].as_array().expect("events"))
        .collect();
    assert_eq!(events.len(), 3);
    assert_eq!(events[0]["lineIndex"], 1);
    assert_eq!(events[0]["claudeUuid"], "u-meta");
    assert_eq!(events[1]["lineIndex"], 2);
    assert_eq!(events[1]["claudeUuid"], "u-real");
    assert_eq!(events[1]["claudeSessionId"], "s-orig");
    assert_eq!(events[2]["lineIndex"], 3);
    assert_eq!(events[2]["claudeUuid"], "u-recap");

    let done = responses.last().expect("done");
    assert_eq!(done["kind"], "providerDone");
    assert_eq!(done["consumedBytes"], payload.len() as u64);
    assert_eq!(done["conversation"], true);
    assert_eq!(done["observedSessionId"], "s-orig");
    assert_eq!(done["observedCwd"], "/work/a");
}

#[test]
fn omp_extracts_session_metadata_and_fork_tip_while_filtering_non_display_rows() {
    let l1 = r#"{"type":"session","id":"omp-1","cwd":"/repo/omp"}"#;
    let l2 = r#"{"type":"thinking_level_change","level":"high"}"#;
    let l3 = r#"{"type":"custom_message","id":"c1","display":false,"content":"hidden"}"#;
    let l4 = r#"{"type":"message","id":"m1","message":{"role":"user","content":"hi"}}"#;
    let l5 = r#"{"type":"message","id":"m2","message":{"role":"assistant","stopReason":"stop","content":[{"type":"text","text":"yo"}]}}"#;
    let payload = format!("{l1}\n{l2}\n{l3}\n{l4}\n{l5}\n");

    let responses = run_provider("omp", &[payload.as_bytes()], None);
    let events: Vec<&Value> = responses
        .iter()
        .filter(|r| r["kind"] == "providerBatch")
        .flat_map(|r| r["events"].as_array().expect("events"))
        .collect();
    assert_eq!(events.len(), 2);
    assert_eq!(events[0]["recordId"], "m1");
    assert_eq!(events[0]["forkTipRole"], "user");
    assert_eq!(events[0]["forkTipTerminal"], false);
    assert_eq!(events[1]["recordId"], "m2");
    assert_eq!(events[1]["forkTipRole"], "assistant");
    assert_eq!(events[1]["forkTipTerminal"], true);

    let done = responses.last().expect("done");
    assert_eq!(done["observedSessionId"], "omp-1");
    assert_eq!(done["observedCwd"], "/repo/omp");
}

#[test]
fn grok_and_antigravity_filter_noise_and_preserve_physical_offsets_with_corrupt_utf8() {
    // Invalid UTF-8 bytes inside a Grok line must keep exact physical byte offset for the next line.
    let mut grok_bytes = Vec::new();
    grok_bytes.extend_from_slice(br#"{"type":"user","id":"g1","synthetic_reason":"bootstrap","content":"skip"}"#);
    grok_bytes.push(b'\n');
    let line2_offset = grok_bytes.len() as u64;
    grok_bytes.extend_from_slice(br#"{"type":"user","id":"g2","content":"hi "#);
    grok_bytes.extend_from_slice(&[0xff, 0xfe]);
    grok_bytes.extend_from_slice(br#""}"#);
    grok_bytes.push(b'\n');
    let line3_offset = grok_bytes.len() as u64;
    grok_bytes.extend_from_slice(br#"{"type":"assistant","content":"ok"}"#);
    grok_bytes.push(b'\n');

    let responses = run_provider("grok", &[&grok_bytes[..line2_offset as usize + 12], &grok_bytes[line2_offset as usize + 12..]], None);
    let events: Vec<&Value> = responses
        .iter()
        .filter(|r| r["kind"] == "providerBatch")
        .flat_map(|r| r["events"].as_array().expect("events"))
        .collect();
    assert_eq!(events.len(), 2);
    assert_eq!(events[0]["offset"], line2_offset);
    assert_eq!(events[0]["recordId"], "g2");
    assert_eq!(events[1]["offset"], line3_offset);
    assert_eq!(events[1]["recordId"], "#2");

    let agy_payload = concat!(
        "{\"step_index\":0,\"source\":\"SYSTEM\",\"type\":\"CHECKPOINT\",\"content\":\"skip\"}\n",
        "{\"step_index\":1,\"source\":\"USER_EXPLICIT\",\"type\":\"USER_INPUT\",\"content\":\"ask\"}\n",
        "{\"step_index\":\"2\",\"source\":\"MODEL\",\"type\":\"PLANNER_RESPONSE\",\"content\":\"ans\"}\n",
    );
    let agy_resp = run_provider("antigravity", &[agy_payload.as_bytes()], None);
    let agy_events: Vec<&Value> = agy_resp
        .iter()
        .filter(|r| r["kind"] == "providerBatch")
        .flat_map(|r| r["events"].as_array().expect("events"))
        .collect();
    assert_eq!(agy_events.len(), 2);
    assert_eq!(agy_events[0]["recordId"], "step:1");
    assert_eq!(agy_events[1]["recordId"], "step:2");
}

#[test]
fn oversized_record_and_truncated_protocol_fail_closed() {
    let big = format!("{{\"type\":\"user\",\"content\":\"{}\"}}\n", "x".repeat(256));
    let mut input = Vec::new();
    input.extend_from_slice(b"@start {\"provider\":\"grok\",\"maxRecordBytes\":64}\n");
    input.extend_from_slice(format!("@chunk {}\n", big.len()).as_bytes());
    input.extend_from_slice(big.as_bytes());
    input.push(b'\n');

    let mut out = Vec::new();
    let res = serve_provider_history(Cursor::new(input), &mut out);
    // Error response written on @chunk, then EOF without @eof returns Invalid.
    assert!(res.is_err());
    let text = String::from_utf8(out).expect("utf8");
    let first: Value = serde_json::from_str(text.lines().next().expect("line")).expect("json");
    assert_eq!(first["kind"], "providerError");
    assert!(
        first["message"]
            .as_str()
            .unwrap_or("")
            .contains("exceeds 64 byte limit")
    );
}
