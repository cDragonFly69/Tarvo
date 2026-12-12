use serde_json::Value;
use std::io::Cursor;
use tavro_history::serve_codex_history;

fn run_protocol(input: &[u8]) -> Result<Vec<Value>, String> {
    let mut output = Vec::new();
    serve_codex_history(Cursor::new(input), &mut output).map_err(|e| e.to_string())?;
    let text = String::from_utf8(output).map_err(|e| e.to_string())?;
    text.lines()
        .map(|line| serde_json::from_str(line).map_err(|e| e.to_string()))
        .collect()
}

fn push_chunk(buf: &mut Vec<u8>, cmd: &str, data: &[u8]) {
    buf.extend_from_slice(format!("{cmd} {}\n", data.len()).as_bytes());
    buf.extend_from_slice(data);
}

#[test]
fn header_inspection_validates_paginated_lineage_and_rejects_invalid_positions() {
    let mut input = Vec::new();
    let header_line = b"{\"type\":\"session_meta\",\"payload\":{\"history_mode\":\"paginated\",\"history_base\":{\"thread_id\":\"01a17c7f-6f58-7a73-b87a-a8702ff2da17\",\"end_ordinal_exclusive\":5,\"end_byte_offset\":512}}}\n";
    input.extend_from_slice(b"@header_start 0\n");
    push_chunk(&mut input, "@header_chunk", b"\n   \n");
    push_chunk(&mut input, "@header_chunk", &header_line[..20]);
    push_chunk(&mut input, "@header_chunk", &header_line[20..]);

    // Invalid UUID in history_base -> codexError
    let bad_uuid = b"{\"type\":\"session_meta\",\"payload\":{\"history_mode\":\"paginated\",\"history_base\":{\"thread_id\":\"not-a-uuid\",\"end_ordinal_exclusive\":1,\"end_byte_offset\":1}}}\n";
    input.extend_from_slice(b"@header_start 0\n");
    push_chunk(&mut input, "@header_chunk", bad_uuid);

    // Non-paginated with has_end=1 -> codexError
    let legacy_header = b"{\"type\":\"session_meta\",\"payload\":{\"id\":\"abc\"}}\n";
    input.extend_from_slice(b"@header_start 1\n");
    push_chunk(&mut input, "@header_chunk", legacy_header);

    // Empty file with has_end=0 -> null digest, not paginated
    input.extend_from_slice(b"@header_start 0\n@header_eof\n");

    let responses = run_protocol(&input).expect("protocol succeeds");
    assert_eq!(responses[0]["kind"], "codexHeaderNeedMore");
    assert_eq!(responses[1]["kind"], "codexHeaderNeedMore");
    assert_eq!(responses[2]["kind"], "codexHeader");
    assert_eq!(responses[2]["paginated"], true);
    assert_eq!(
        responses[2]["base"]["thread_id"],
        "01a17c7f-6f58-7a73-b87a-a8702ff2da17"
    );
    assert_eq!(responses[2]["base"]["end_ordinal_exclusive"], 5);
    assert_eq!(responses[2]["base"]["end_byte_offset"], 512);
    assert_eq!(responses[2]["headerDigest"].as_str().map(str::len), Some(64));

    assert_eq!(responses[3]["kind"], "codexError");
    assert_eq!(
        responses[3]["message"],
        "The conversation history position is invalid."
    );

    assert_eq!(responses[4]["kind"], "codexError");
    assert_eq!(
        responses[4]["message"],
        "The conversation history source is not paginated."
    );

    assert_eq!(responses[5]["kind"], "codexHeader");
    assert!(responses[5]["headerDigest"].is_null());
    assert_eq!(responses[5]["paginated"], false);
    assert!(responses[5]["base"].is_null());

    assert_eq!(responses[6]["kind"], "codexHistoryDone");
    assert_eq!(responses[6]["totalBytes"], 0);
}

#[test]
fn invalid_utf8_and_split_multibyte_preserve_exact_physical_byte_offsets() {
    // Line 0: session_meta (paginated)
    let line0 = b"{\"ordinal\":0,\"type\":\"session_meta\",\"payload\":{\"history_mode\":\"paginated\"}}\n";
    // Line 1: contains raw invalid byte 0xff in "s\xffy" AND valid 4-byte emoji "\xf0\x9f\x9a\x80"
    let mut line1 = Vec::new();
    line1.extend_from_slice(b"{\"ordinal\":1,\"type\":\"event_msg\",\"payload\":{\"type\":\"item_completed\",\"item\":{\"id\":\"m1\",\"text\":\"s");
    line1.push(0xff);
    line1.extend_from_slice(b"y\xf0\x9f\x9a\x80\"}}}\n");

    let total_len = (line0.len() + line1.len()) as u64;

    // First inspect header to get exact headerDigest
    let mut hdr_in = Vec::new();
    hdr_in.extend_from_slice(b"@header_start 1\n");
    push_chunk(&mut hdr_in, "@header_chunk", line0);
    let hdr_out = run_protocol(&hdr_in).expect("header ok");
    let digest = hdr_out[0]["headerDigest"].as_str().expect("digest");

    // Stream segment 1 byte at a time to stress chunk boundaries across invalid UTF-8 and 4-byte UTF-8!
    let mut raw = Vec::new();
    raw.extend_from_slice(line0);
    raw.extend_from_slice(&line1);

    let mut seg_in = Vec::new();
    let cfg = serde_json::json!({
        "rolloutId": "seg-1",
        "paginated": true,
        "startOrdinal": 0,
        "endOrdinalExclusive": 2,
        "endByteOffset": total_len,
        "headerDigest": digest,
        "selected": false,
        "mode": "import"
    });
    seg_in.extend_from_slice(format!("@segment_start {cfg}\n").as_bytes());
    for byte in &raw {
        push_chunk(&mut seg_in, "@segment_chunk", &[*byte]);
    }
    seg_in.extend_from_slice(b"@segment_end\n");

    let responses = run_protocol(&seg_in).expect("segment ok");
    let mut events = Vec::new();
    for resp in &responses {
        if resp["kind"] == "codexBatch" {
            if let Some(arr) = resp["events"].as_array() {
                events.extend(arr.iter().cloned());
            }
        } else if resp["kind"] == "codexError" {
            panic!("unexpected error: {}", resp["message"]);
        }
    }
    assert_eq!(events.len(), 2);
    assert_eq!(events[0]["offset"], 0);
    assert_eq!(events[0]["ordinal"], 0);
    assert_eq!(events[1]["offset"], line0.len() as u64);
    assert_eq!(events[1]["ordinal"], 1);
    assert_eq!(events[1]["recordId"], "seg-1:m1");
    assert!(events[1]["line"].as_str().unwrap().contains("s\u{FFFD}y🚀"));

    let done = responses.last().unwrap();
    assert_eq!(done["kind"], "codexHistoryDone");
    assert_eq!(done["totalBytes"], total_len);
}

#[test]
fn oversized_compacted_record_is_replaced_while_preserving_exact_byte_offset() {
    let line0 = b"{\"ordinal\":0,\"type\":\"session_meta\",\"payload\":{\"history_mode\":\"paginated\"}}\n";
    let mut hdr_in = Vec::new();
    hdr_in.extend_from_slice(b"@header_start 1\n");
    push_chunk(&mut hdr_in, "@header_chunk", line0);
    let hdr_out = run_protocol(&hdr_in).expect("header ok");
    let digest = hdr_out[0]["headerDigest"].as_str().expect("digest");

    // Build >16 MiB compacted record
    let prefix = b"{\"timestamp\":\"2026-10-27T00:00:00.000Z\",\"ordinal\":1,\"type\":\"compacted\",\"payload\":{\"data\":\"";
    let suffix = b"\"}}\n";
    let payload_len = 16 * 1024 * 1024 + 64;
    let compacted_len = prefix.len() + payload_len + suffix.len();
    let line2 = b"{\"ordinal\":2,\"type\":\"event_msg\",\"payload\":{\"type\":\"task_started\",\"turn_id\":\"t1\"}}\n";
    let total_len = (line0.len() + compacted_len + line2.len()) as u64;

    let mut seg_in = Vec::new();
    let cfg = serde_json::json!({
        "rolloutId": "seg-big",
        "paginated": true,
        "startOrdinal": 0,
        "endOrdinalExclusive": 3,
        "endByteOffset": total_len,
        "headerDigest": digest,
        "selected": true,
        "mode": "import"
    });
    seg_in.extend_from_slice(format!("@segment_start {cfg}\n").as_bytes());
    push_chunk(&mut seg_in, "@segment_chunk", line0);
    push_chunk(&mut seg_in, "@segment_chunk", prefix);
    let chunk_a = vec![b'a'; 256 * 1024];
    let mut remaining = payload_len;
    while remaining > 0 {
        let n = remaining.min(chunk_a.len());
        push_chunk(&mut seg_in, "@segment_chunk", &chunk_a[..n]);
        remaining -= n;
    }
    push_chunk(&mut seg_in, "@segment_chunk", suffix);
    push_chunk(&mut seg_in, "@segment_chunk", line2);
    seg_in.extend_from_slice(b"@segment_end\n");

    let responses = run_protocol(&seg_in).expect("oversized compacted succeeds");
    let mut events = Vec::new();
    for resp in &responses {
        if resp["kind"] == "codexError" {
            panic!("unexpected error: {}", resp["message"]);
        }
        if resp["kind"] == "codexBatch" {
            events.extend(resp["events"].as_array().unwrap().iter().cloned());
        }
    }
    assert_eq!(events.len(), 2);
    assert_eq!(events[1]["ordinal"], 2);
    assert_eq!(events[1]["offset"], (line0.len() + compacted_len) as u64);
    assert_eq!(responses.last().unwrap()["totalBytes"], total_len);
}

#[test]
fn filters_noise_while_preserving_visit_index_and_paginates_large_chunks() {
    let mut seg_in = Vec::new();
    let line0 = b"{\"type\":\"session_meta\",\"payload\":{\"id\":\"sess-1\"}}\n";
    let mut hdr_in = Vec::new();
    hdr_in.extend_from_slice(b"@header_start 0\n");
    push_chunk(&mut hdr_in, "@header_chunk", line0);
    let digest = run_protocol(&hdr_in).unwrap()[0]["headerDigest"]
        .as_str()
        .unwrap()
        .to_string();

    let cfg = serde_json::json!({
        "rolloutId": "legacy-1",
        "paginated": false,
        "startOrdinal": 0,
        "endOrdinalExclusive": null,
        "endByteOffset": null,
        "headerDigest": digest,
        "selected": true,
        "mode": "import"
    });
    seg_in.extend_from_slice(format!("@segment_start {cfg}\n").as_bytes());
    let mut body = Vec::new();
    body.extend_from_slice(line0); // visitIndex 0 (emitted: session_meta)
    body.extend_from_slice(b"{\"type\":\"turn_context\",\"payload\":{}}\n"); // visitIndex 1 (filtered!)
    body.extend_from_slice(b"{\"type\":\"event_msg\",\"payload\":{\"type\":\"token_count\"}}\n"); // visitIndex 2 (filtered!)
    for i in 0..300 {
        body.extend_from_slice(
            format!(
                "{{\"type\":\"event_msg\",\"payload\":{{\"type\":\"user_message\",\"message\":\"m{i}\"}}}}\n"
            )
            .as_bytes(),
        );
    }
    push_chunk(&mut seg_in, "@segment_chunk", &body);
    // 301 emitted events > MAX_BATCH_EVENTS (256), so need @segment_next!
    seg_in.extend_from_slice(b"@segment_next\n");
    seg_in.extend_from_slice(b"@segment_end\n");

    let responses = run_protocol(&seg_in).expect("paged legacy succeeds");
    assert_eq!(responses[0]["kind"], "codexBatch");
    assert_eq!(responses[0]["more"], true);
    assert_eq!(responses[0]["events"].as_array().unwrap().len(), 256);
    assert_eq!(responses[1]["kind"], "codexBatch");
    assert_eq!(responses[1]["more"], false);
    assert_eq!(responses[1]["events"].as_array().unwrap().len(), 45);
    // First user_message is at visitIndex 3 (after session_meta=0, turn_context=1, token_count=2)
    assert_eq!(responses[0]["events"][1]["visitIndex"], 3);
    assert_eq!(responses[0]["events"][1]["ordinal"], 3);
    assert_eq!(responses[1]["events"].as_array().unwrap().last().unwrap()["visitIndex"], 302);
}

#[test]
fn strict_boundary_errors_and_protocol_truncation_fail_closed() {
    // 1. Truncated protocol (EOF while segment active) -> Err
    let trunc = b"@segment_start {\"rolloutId\":\"a\",\"paginated\":false,\"startOrdinal\":0,\"endOrdinalExclusive\":null,\"endByteOffset\":null,\"headerDigest\":null,\"selected\":true,\"mode\":\"import\"}\n";
    assert!(run_protocol(trunc).is_err());

    // 2. Unknown command -> Err
    assert!(run_protocol(b"@bogus\n").is_err());

    // 3. Header tamper between pass 1 and pass 2 -> codexError
    let mut tamper = Vec::new();
    let cfg = serde_json::json!({
        "rolloutId": "a",
        "paginated": true,
        "startOrdinal": 0,
        "endOrdinalExclusive": 1,
        "endByteOffset": 10,
        "headerDigest": "0000000000000000000000000000000000000000000000000000000000000000",
        "selected": false,
        "mode": "import"
    });
    tamper.extend_from_slice(format!("@segment_start {cfg}\n").as_bytes());
    push_chunk(&mut tamper, "@segment_chunk", b"{\"ordinal\":0}\n");
    let out = run_protocol(&tamper).expect("domain error is framed");
    assert_eq!(out[0]["kind"], "codexError");
    assert_eq!(
        out[0]["message"],
        "The conversation history source changed during import."
    );
}

#[test]
fn preserves_trailing_u0085_in_record_ids_and_emits_unparsed_js_lines() {
    let line0 = b"{\"type\":\"session_meta\",\"payload\":{\"history_mode\":\"paginated\"}}\n";
    let mut hdr_in = Vec::new();
    hdr_in.extend_from_slice(b"@header_start 0\n");
    push_chunk(&mut hdr_in, "@header_chunk", line0);
    let digest = run_protocol(&hdr_in).unwrap()[0]["headerDigest"]
        .as_str()
        .unwrap()
        .to_string();

    let mut seg_in = Vec::new();
    let cfg = serde_json::json!({
        "rolloutId": "seg-nel",
        "paginated": true,
        "startOrdinal": 0,
        "endOrdinalExclusive": null,
        "endByteOffset": null,
        "headerDigest": digest,
        "selected": true,
        "mode": "import"
    });
    seg_in.extend_from_slice(format!("@segment_start {cfg}\n").as_bytes());
    let nel_line = "{\"type\":\"event_msg\",\"payload\":{\"type\":\"item_completed\",\"item\":{\"id\":\"msg-1\\u0085\",\"type\":\"UserMessage\",\"content\":[{\"type\":\"text\",\"text\":\"hi\"}]}}}\n";
    let surrogate_line = "{\"type\":\"event_msg\",\"payload\":{\"type\":\"item_completed\",\"item\":{\"id\":\"msg-2\",\"type\":\"UserMessage\",\"content\":[{\"type\":\"text\",\"text\":\"\\ud800\"}]}}}\n";
    let mut body = Vec::new();
    body.extend_from_slice(line0);
    body.extend_from_slice(nel_line.as_bytes());
    body.extend_from_slice(surrogate_line.as_bytes());
    push_chunk(&mut seg_in, "@segment_chunk", &body);
    seg_in.extend_from_slice(b"@segment_end\n");

    let responses = run_protocol(&seg_in).expect("paginated nel+surrogate succeeds");
    let events = responses[0]["events"].as_array().unwrap();
    assert_eq!(events.len(), 3);
    assert_eq!(events[1]["recordId"], "seg-nel:msg-1\u{0085}");
    assert_eq!(events[1]["emitRecord"], true);
    assert_eq!(events[2]["emitRecord"], true);

    // Non-paginated line with lone surrogate must also be emitted to host decoder (not silently dropped).
    let legacy_line = "{\"type\":\"event_msg\",\"payload\":{\"type\":\"user_message\",\"message\":\"hi\\ud800\"}}\n";
    let mut legacy_hdr = Vec::new();
    legacy_hdr.extend_from_slice(b"@header_start 0\n");
    push_chunk(&mut legacy_hdr, "@header_chunk", legacy_line.as_bytes());
    let legacy_digest = run_protocol(&legacy_hdr).unwrap()[0]["headerDigest"]
        .as_str()
        .unwrap()
        .to_string();

    let mut legacy_seg = Vec::new();
    let legacy_cfg = serde_json::json!({
        "rolloutId": "legacy-surrogate",
        "paginated": false,
        "startOrdinal": 0,
        "endOrdinalExclusive": null,
        "endByteOffset": null,
        "headerDigest": legacy_digest,
        "selected": true,
        "mode": "import"
    });
    legacy_seg.extend_from_slice(format!("@segment_start {legacy_cfg}\n").as_bytes());
    push_chunk(&mut legacy_seg, "@segment_chunk", legacy_line.as_bytes());
    legacy_seg.extend_from_slice(b"@segment_end\n");

    let legacy_responses = run_protocol(&legacy_seg).expect("legacy surrogate succeeds");
    let legacy_events = legacy_responses[0]["events"].as_array().unwrap();
    assert_eq!(legacy_events.len(), 1);
    assert_eq!(legacy_events[0]["emitVisit"], true);
}
