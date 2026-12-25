use std::{fs, path::Path};

use tavro_usage::{SessionInspectorRequest, inspect_session};

fn request(path: Option<&str>) -> SessionInspectorRequest {
    let workspace_path = path.and_then(|value| {
        Path::new(value)
            .parent()
            .and_then(|parent| parent.to_str())
            .map(str::to_string)
    });
    SessionInspectorRequest {
        provider: "antigravity".to_string(),
        session_id: None,
        workspace_path,
        transcript_path: path.map(str::to_string),
        model_label: Some("Gemini Neon".to_string()),
        context_window_tokens: Some(1_000_000),
        time_zone_offset_minutes: Some(0),
        ..Default::default()
    }
}

#[test]
fn splits_turns_cache_hits_and_seven_segments() {
    let file = tempfile::NamedTempFile::new().unwrap();
    fs::write(
        file.path(),
        r#"{"kind":"inspector-meta","provider":"antigravity","modelLabel":"Gemini Neon","contextWindowTokens":1000000}
{"kind":"context-segment","key":"messages","tokens":22000}
{"kind":"context-item","segment":"memory_files","name":"MEMORY.md","tokens":8000}
{"kind":"context-item","segment":"memory_files","name":"AGENTS.md","tokens":6000}
{"kind":"context-segment","key":"system_tools","tokens":11000}
{"kind":"context-item","segment":"mcp_tools","name":"web/search","tokens":12000}
{"kind":"context-segment","key":"system_prompt","tokens":4250}
{"kind":"context-item","segment":"skills","name":"tavro-cli","tokens":30000}
{"kind":"context-segment","key":"subagents","tokens":1742}
{"kind":"user","text":"你好 <USER_SETTINGS_CHANGE> The user changed the theme","timestamp":"2026-12-25T09:36:50Z"}
{"kind":"request","id":"turn1","timestampMs":1766659019000,"inputTokens":56000,"outputTokens":75,"reasoningTokens":20,"cacheReadTokens":0,"durationMs":9000,"tools":[{"name":"回复","kind":"reply"}]}
{"kind":"user","text":"我这个相对于 kettu 有什么区别","timestamp":"2026-12-25T09:36:58Z"}
{"kind":"request","id":"a","timestamp":"2026-12-25T09:36:59Z","inputTokens":58000,"outputTokens":470,"reasoningTokens":100,"cacheReadTokens":0,"durationMs":11000,"tools":[{"name":"fast_search","kind":"search"},{"name":"fast_grep","kind":"search"},{"name":"fast_read","kind":"search"}]}
{"kind":"request","id":"b","timestamp":"2026-12-25T09:38:31Z","inputTokens":95000,"outputTokens":2994,"reasoningTokens":400,"cacheReadTokens":91200,"durationMs":32000,"tools":[{"name":"回复","kind":"reply"}]}
"#,
    )
    .unwrap();
    let report = inspect_session(request(Some(file.path().to_str().unwrap())));
    assert_eq!(report.notice, None);
    assert_eq!(report.provider_label, "Antigravity");
    assert_eq!(report.context_breakdown.segments.len(), 7);
    assert_eq!(report.context_breakdown.segments[0].label, "Messages");
    assert_eq!(report.context_breakdown.segments[0].tokens, 22_000);
    assert_eq!(report.context_breakdown.segments[1].items.len(), 2);
    assert_eq!(report.context_breakdown.segments[1].tokens, 14_000);
    assert!(report.context_breakdown.segments[4].percent < 1.0);
    assert_eq!(report.turns.len(), 2);
    assert_eq!(report.turns[0].request_count, 1);
    assert_eq!(report.turns[1].request_count, 2);
    assert_eq!(
        report.turns[1].user_preview,
        "我这个相对于 kettu 有什么区别"
    );
    assert_eq!(report.turns[1].requests[0].time_label, "09:36:59");
    assert_eq!(report.turns[1].requests[0].cache_hit_percent, 0);
    assert_eq!(report.turns[1].requests[0].tools[0].name, "fast_search");
    assert_eq!(report.turns[1].requests[1].cache_hit_percent, 96);
    assert_eq!(report.last_request.output_tokens, 2994);
    assert_eq!(report.last_request.cache_hit_percent, 96);
    assert_eq!(report.session_totals.request_count, Some(3));
    assert!(report.session_totals.cache_hit_percent > 0);
}

#[test]
fn reads_claude_jsonl_usage_without_an_explicit_breakdown() {
    let file = tempfile::NamedTempFile::new().unwrap();
    fs::write(
        file.path(),
        r#"{"type":"user","message":{"role":"user","content":"Please read MEMORY.md before editing"},"timestamp":"2026-12-25T01:00:00Z"}
{"type":"assistant","timestamp":"2026-12-25T01:00:08Z","message":{"model":"claude-sonnet","usage":{"input_tokens":1000,"output_tokens":50,"cache_read_input_tokens":4000},"content":[{"type":"tool_use","name":"search_web"},{"type":"text","text":"done"}]}}
"#,
    )
    .unwrap();
    let mut input = request(Some(file.path().to_str().unwrap()));
    input.provider = "claude".to_string();
    input.model_label = None;
    input.context_window_tokens = None;
    let report = inspect_session(input);
    assert_eq!(report.provider_label, "Claude");
    assert_eq!(report.context_breakdown.model_label, "claude-sonnet");
    assert_eq!(report.context_breakdown.context_window_tokens, 200_000);
    assert_eq!(report.turns.len(), 1);
    assert_eq!(report.turns[0].requests[0].input_tokens, 5_000);
    assert_eq!(report.turns[0].requests[0].cache_hit_percent, 80);
    assert_eq!(report.turns[0].requests[0].tools[0].kind, "search");
    assert_eq!(
        report.context_breakdown.segments[1].items[0].name,
        "MEMORY.md"
    );
    assert_eq!(report.context_breakdown.used_tokens, 5_000);
}

#[test]
fn missing_transcript_is_a_notice_and_still_returns_seven_rows() {
    let report = inspect_session(request(Some(
        "/tmp/tavro-session-inspector-missing-file.jsonl",
    )));
    assert_eq!(report.notice.as_deref(), Some("missing"));
    assert_eq!(report.context_breakdown.segments.len(), 7);
    assert_eq!(report.session_totals.request_count, Some(0));
    assert_eq!(report.last_request.cache_hit_percent, 0);
}

#[test]
fn groups_mcp_definitions_under_the_server_name() {
    let file = tempfile::NamedTempFile::new().unwrap();
    fs::write(
        file.path(),
        r#"{"type":"assistant","timestamp":"2026-12-25T02:00:00Z","message":{"usage":{"input_tokens":100,"output_tokens":1},"content":[{"type":"text","text":"ok"}]},"mcpServers":{"web":{"tools":["search"]}},"skills":[{"name":"apple-design"}],"subagents":[{"name":"reviewer","tokens":40}]}
"#,
    )
    .unwrap();
    let report = inspect_session(request(Some(file.path().to_str().unwrap())));
    let mcp = &report.context_breakdown.segments[3];
    assert_eq!(mcp.items[0].name, "web");
    assert!(mcp.items[0].tokens > 0);
    assert_eq!(
        report.context_breakdown.segments[5].items[0].name,
        "apple-design"
    );
    assert_eq!(
        report.context_breakdown.segments[6].items[0].name,
        "reviewer"
    );
}

#[test]
fn rejects_transcript_outside_allowed_roots() {
    let file = tempfile::NamedTempFile::new().unwrap();
    fs::write(
        file.path(),
        r#"{"kind":"request","id":"leak","inputTokens":100,"outputTokens":10}"#,
    )
    .unwrap();
    let input = SessionInspectorRequest {
        provider: "claude".to_string(),
        session_id: None,
        workspace_path: None,
        transcript_path: Some(file.path().to_string_lossy().to_string()),
        model_label: None,
        context_window_tokens: None,
        time_zone_offset_minutes: Some(0),
        ..Default::default()
    };
    let report = inspect_session(input);
    assert_eq!(report.notice.as_deref(), Some("forbidden"));
    assert_eq!(report.turns.len(), 0);
    assert_eq!(report.session_totals.request_count, Some(0));
}

#[test]
fn rejects_dotdot_traversal_and_symlink_escaping_workspace_root() {
    let outer = tempfile::tempdir().unwrap();
    let workspace = outer.path().join("workspace");
    fs::create_dir(&workspace).unwrap();
    let secret = outer.path().join("secret.jsonl");
    fs::write(
        &secret,
        r#"{"kind":"request","id":"secret","inputTokens":500,"outputTokens":20}"#,
    )
    .unwrap();

    let traversal = workspace.join("..").join("secret.jsonl");
    let traversal_report = inspect_session(SessionInspectorRequest {
        provider: "claude".to_string(),
        session_id: None,
        workspace_path: Some(workspace.to_string_lossy().to_string()),
        transcript_path: Some(traversal.to_string_lossy().to_string()),
        model_label: None,
        context_window_tokens: None,
        time_zone_offset_minutes: Some(0),
        ..Default::default()
    });
    assert_eq!(traversal_report.notice.as_deref(), Some("forbidden"));
    assert_eq!(traversal_report.turns.len(), 0);

    #[cfg(unix)]
    {
        let link = workspace.join("link.jsonl");
        std::os::unix::fs::symlink(&secret, &link).unwrap();
        let symlink_report = inspect_session(SessionInspectorRequest {
            provider: "claude".to_string(),
            session_id: None,
            workspace_path: Some(workspace.to_string_lossy().to_string()),
            transcript_path: Some(link.to_string_lossy().to_string()),
            model_label: None,
            context_window_tokens: None,
            time_zone_offset_minutes: Some(0),
            ..Default::default()
        });
        assert_eq!(symlink_report.notice.as_deref(), Some("forbidden"));
        assert_eq!(symlink_report.turns.len(), 0);
    }
}

#[test]
fn deduplicates_streaming_chunks_by_request_id() {
    let file = tempfile::NamedTempFile::new().unwrap();
    fs::write(
        file.path(),
        r#"{"type":"user","message":{"role":"user","content":"Check streaming dedup"},"timestamp":"2026-12-25T03:00:00Z"}
{"type":"assistant","requestId":"req_stream_1","timestamp":"2026-12-25T03:00:01Z","message":{"id":"msg_1","model":"claude-sonnet","usage":{"input_tokens":1000,"output_tokens":10,"cache_read_input_tokens":4000},"content":[{"type":"tool_use","name":"search_web"}]}}
{"type":"assistant","requestId":"req_stream_1","timestamp":"2026-12-25T03:00:03Z","message":{"id":"msg_1","model":"claude-sonnet","usage":{"input_tokens":1000,"output_tokens":85,"cache_read_input_tokens":4000},"content":[{"type":"text","text":"final answer"}]}}
"#,
    )
    .unwrap();
    let mut input = request(Some(file.path().to_str().unwrap()));
    input.provider = "claude".to_string();
    input.model_label = None;
    let report = inspect_session(input);
    assert_eq!(report.turns.len(), 1);
    assert_eq!(report.turns[0].request_count, 1);
    assert_eq!(report.session_totals.request_count, Some(1));
    assert_eq!(report.turns[0].requests[0].output_tokens, 85);
    assert_eq!(report.turns[0].requests[0].tools.len(), 1);
    assert_eq!(report.turns[0].requests[0].tools[0].name, "search_web");
}

#[test]
fn parses_codex_token_count_nested_usage_and_dedups_identical_snapshots() {
    let file = tempfile::NamedTempFile::new().unwrap();
    fs::write(
        file.path(),
        r#"{"type":"session_meta","payload":{"id":"codex-sess-1","cwd":"/tmp/work"}}
{"type":"turn_context","payload":{"turn_id":"t1","model":"gpt-5.4","cwd":"/tmp/work"}}
{"type":"event_msg","timestamp":"2026-12-25T04:00:00Z","payload":{"type":"user_message","message":"Inspect Codex usage"}}
{"type":"event_msg","timestamp":"2026-12-25T04:00:05Z","payload":{"type":"token_count","info":{"last_token_usage":{"input_tokens":12000,"cached_input_tokens":9600,"output_tokens":350,"reasoning_output_tokens":120},"total_token_usage":{"input_tokens":12000,"cached_input_tokens":9600,"output_tokens":350,"reasoning_output_tokens":120},"model_context_window":258400}}}
{"type":"event_msg","timestamp":"2026-12-25T04:00:06Z","payload":{"type":"token_count","info":{"last_token_usage":{"input_tokens":12000,"cached_input_tokens":9600,"output_tokens":350,"reasoning_output_tokens":120},"total_token_usage":{"input_tokens":12000,"cached_input_tokens":9600,"output_tokens":350,"reasoning_output_tokens":120},"model_context_window":258400}}}
"#,
    )
    .unwrap();
    let mut input = request(Some(file.path().to_str().unwrap()));
    input.provider = "codex".to_string();
    input.model_label = None;
    input.context_window_tokens = None;
    let report = inspect_session(input);
    assert_eq!(report.provider_label, "Codex");
    assert_eq!(report.context_breakdown.model_label, "gpt-5.4");
    assert_eq!(report.context_breakdown.context_window_tokens, 258_400);
    assert_eq!(report.turns.len(), 1);
    assert_eq!(report.turns[0].user_preview, "Inspect Codex usage");
    assert_eq!(report.turns[0].request_count, 1);
    assert_eq!(report.turns[0].requests[0].input_tokens, 12_000);
    assert_eq!(report.turns[0].requests[0].output_tokens, 350);
    assert_eq!(report.turns[0].requests[0].reasoning_tokens, 120);
    assert_eq!(report.turns[0].requests[0].cache_hit_percent, 80);
}

#[test]
fn parses_antigravity_transcript_with_seven_segments_cache_hits_and_turns() {
    let dir = tempfile::tempdir().unwrap();
    fs::write(
        dir.path().join("AGENTS.md"),
        "# Workspace Rules\nAlways keep checks green.\n".repeat(40),
    )
    .unwrap();
    let transcript = dir.path().join("transcript.jsonl");
    fs::write(
        &transcript,
        r#"{"step_index":0,"source":"USER_EXPLICIT","type":"USER_INPUT","status":"DONE","created_at":"2026-12-25T05:22:26Z","content":"<USER_REQUEST>\nInspect context breakdown\n</USER_REQUEST>"}
{"step_index":1,"source":"SYSTEM_SDK","type":"SYSTEM_MESSAGE","status":"DONE","created_at":"2026-12-25T05:22:27Z","content":"System instructions and workspace snapshot context"}
{"step_index":2,"source":"MODEL","type":"PLANNER_RESPONSE","status":"DONE","created_at":"2026-12-25T05:22:29Z","model":"gemini-4-neon-medium","input_tokens":50000,"cache_read_tokens":0,"output_tokens":420,"thinking":"Inspecting workspace files","tool_calls":[{"name":"read_file","args":{"Path":"/workspace/skills/demo-skill/SKILL.md"}},{"name":"call_mcp_tool","args":{"ServerName":"agy-fast","ToolName":"batch_search","Arguments":"{}"}},{"name":"invoke_subagent","args":{"Role":"Researcher","Prompt":"scan"}},{"name":"run_command","args":{"CommandLine":"git status"}}]}
{"step_index":3,"source":"MODEL","type":"GENERIC","status":"DONE","created_at":"2026-12-25T05:22:34Z","content":"tool result payload"}
{"step_index":4,"source":"MODEL","type":"PLANNER_RESPONSE","status":"DONE","created_at":"2026-12-25T05:22:36Z","model":"gemini-4-neon-medium","input_tokens":4000,"cache_read_tokens":56000,"output_tokens":300,"content":"All checks look healthy."}
"#,
    )
    .unwrap();
    let report = inspect_session(SessionInspectorRequest {
        provider: "antigravity".to_string(),
        session_id: None,
        workspace_path: Some(dir.path().to_string_lossy().to_string()),
        transcript_path: Some(transcript.to_string_lossy().to_string()),
        model_label: None,
        context_window_tokens: Some(1_048_576),
        time_zone_offset_minutes: Some(0),
        ..Default::default()
    });
    assert_eq!(report.notice, None);
    assert_eq!(report.provider_label, "Antigravity");
    assert_eq!(report.context_breakdown.model_label, "gemini-4-neon-medium");
    assert_eq!(report.context_breakdown.used_tokens, 60_000);
    assert_eq!(report.context_breakdown.segments.len(), 7);
    for seg in &report.context_breakdown.segments {
        assert!(
            seg.tokens > 0,
            "expected non-zero tokens for segment {}",
            seg.key
        );
    }
    assert_eq!(report.turns.len(), 1);
    assert_eq!(report.turns[0].user_preview, "Inspect context breakdown");
    assert_eq!(report.turns[0].request_count, 2);
    assert_eq!(report.turns[0].requests[0].input_tokens, 50_000);
    assert_eq!(report.turns[0].requests[0].duration_ms, 5_000);
    assert_eq!(report.turns[0].requests[1].input_tokens, 60_000);
    assert_eq!(report.turns[0].requests[1].cache_hit_percent, 93);
    assert_eq!(report.last_request.cache_hit_percent, 93);
    assert_eq!(report.session_totals.request_count, Some(2));
}

#[test]
fn falls_back_to_live_usage_when_transcript_not_yet_on_disk() {
    let dir = tempfile::tempdir().unwrap();
    fs::write(dir.path().join("MEMORY.md"), "# Project Memory\nKeep it fast.\n").unwrap();
    let report = inspect_session(SessionInspectorRequest {
        provider: "antigravity".to_string(),
        session_id: Some("unsaved-session-id".to_string()),
        workspace_path: Some(dir.path().to_string_lossy().to_string()),
        transcript_path: None,
        model_label: Some("Gemini Neon".to_string()),
        context_window_tokens: Some(200_000),
        time_zone_offset_minutes: Some(0),
        live_used_tokens: Some(90_000),
        live_cache_read_tokens: Some(90_000),
        live_cache_hit_percent: Some(100),
        live_output_tokens: Some(450),
        live_duration_ms: Some(3_200),
    });
    assert_eq!(report.notice, None);
    assert_eq!(report.context_breakdown.used_tokens, 90_000);
    assert_eq!(report.context_breakdown.used_percent, 45);
    assert_eq!(report.last_request.cache_hit_percent, 100);
    assert_eq!(report.session_totals.request_count, Some(1));
    assert_eq!(report.session_totals.output_tokens, 450);
}
