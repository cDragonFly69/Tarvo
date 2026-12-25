use std::{
    io::Write,
    path::PathBuf,
    process::{Command, Stdio},
};

fn rust_binary() -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../../target/debug/tavro-rust")
}

#[test]
fn usage_session_inspector_prints_seven_segments() {
    let binary = rust_binary();
    assert!(binary.is_file(), "missing {}", binary.display());
    let mut child = Command::new(binary)
        .arg("usage-session-inspector")
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .expect("spawn tavro-rust");
    let stdin = child.stdin.as_mut().expect("stdin");
    stdin
        .write_all(
            br#"{"provider":"grok","modelLabel":"Grok","contextWindowTokens":131072,"transcriptPath":""}"#,
        )
        .expect("write request");
    drop(child.stdin.take());
    let output = child.wait_with_output().expect("wait");
    assert!(
        output.status.success(),
        "stderr {}",
        String::from_utf8_lossy(&output.stderr)
    );
    let report: serde_json::Value = serde_json::from_slice(&output.stdout).expect("json");
    assert_eq!(report["providerLabel"], "Grok");
    assert_eq!(
        report["contextBreakdown"]["segments"]
            .as_array()
            .map(Vec::len),
        Some(7)
    );
    assert_eq!(report["contextBreakdown"]["contextWindowTokens"], 131072);
    assert_eq!(report["sessionTotals"]["requestCount"], 0);
    assert_eq!(report["lastRequest"]["cacheHitPercent"], 0);
}
