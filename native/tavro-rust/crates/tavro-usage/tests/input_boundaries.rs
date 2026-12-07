use std::io::Cursor;
use tavro_usage::{Projection, Provider, UsageError, aggregate, read_events};

#[test]
fn malformed_stream_never_returns_a_partial_success() {
    let input = b"{\"sessionId\":\"a\",\"timestamp\":\"2026-12-07T00:00:00Z\",\"day\":\"2026-12-07\",\"model\":null,\"projectKey\":\"p\",\"projectLabel\":\"p\",\"repoId\":null,\"worktreeId\":null,\"inputTokens\":3,\"cachedInputTokens\":1,\"outputTokens\":2,\"reasoningOutputTokens\":0,\"totalTokens\":5}\n{broken}\n";
    let error = aggregate(
        read_events(Cursor::new(input)),
        Provider::Muse,
        Projection::Daily,
        0,
        "en-US",
    )
    .unwrap_err();
    assert!(matches!(error, UsageError::InvalidLine { line: 2, .. }));
}

#[test]
fn unbounded_lines_are_rejected_before_parsing() {
    let input = vec![b' '; 9 * 1024 * 1024];
    let error = read_events(Cursor::new(input)).next().unwrap().unwrap_err();
    assert!(matches!(error, UsageError::InvalidLine { line: 1, .. }));
}
