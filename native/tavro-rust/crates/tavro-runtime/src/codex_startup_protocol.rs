use crate::codex_startup::{
    CodexStartupProbeRequest, CodexStartupProbeResult, ParsedConfigRead, StartupDiagnostic,
    StartupFailureInput, StartupPhase, StartupPlan, StdoutLineClassification, classify_stdout_line,
    diagnose_startup_failure, parse_config_read_response, plan_codex_startup,
    run_codex_startup_probe,
};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::io::{self, BufRead, Read, Write};

const MAX_CODEX_STARTUP_REQUEST_BYTES: usize = 4 * 1024 * 1024;

fn default_true() -> bool {
    true
}

#[derive(Debug, Deserialize)]
#[serde(tag = "op", rename_all = "snake_case")]
pub enum CodexStartupRequest {
    #[serde(rename_all = "camelCase")]
    PlanHandshake {
        #[serde(default)]
        caller_timeout_ms: Option<u64>,
        #[serde(default = "default_true")]
        is_cold_start: bool,
        phase: StartupPhase,
    },
    #[serde(rename_all = "camelCase")]
    ClassifyLine { line: String },
    #[serde(rename_all = "camelCase")]
    ParseConfigRead {
        response: Value,
        #[serde(default)]
        http_provider: Option<String>,
    },
    #[serde(rename_all = "camelCase")]
    DiagnoseFailure {
        #[serde(flatten)]
        input: StartupFailureInput,
    },
    #[serde(rename_all = "camelCase")]
    ProbeStartup {
        #[serde(flatten)]
        request: CodexStartupProbeRequest,
    },
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CodexStartupResponse {
    pub ok: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub plan: Option<StartupPlan>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub classification: Option<StdoutLineClassification>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub parsed_config: Option<ParsedConfigRead>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub diagnostic: Option<StartupDiagnostic>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub probe: Option<CodexStartupProbeResult>,
}

impl CodexStartupResponse {
    fn ok() -> Self {
        Self {
            ok: true,
            error: None,
            plan: None,
            classification: None,
            parsed_config: None,
            diagnostic: None,
            probe: None,
        }
    }

    fn err(message: impl Into<String>) -> Self {
        Self {
            ok: false,
            error: Some(message.into()),
            plan: None,
            classification: None,
            parsed_config: None,
            diagnostic: None,
            probe: None,
        }
    }
}

pub fn handle_codex_startup_request(req: CodexStartupRequest) -> CodexStartupResponse {
    match req {
        CodexStartupRequest::PlanHandshake {
            caller_timeout_ms,
            is_cold_start,
            phase,
        } => {
            let mut resp = CodexStartupResponse::ok();
            resp.plan = Some(plan_codex_startup(caller_timeout_ms, is_cold_start, phase));
            resp
        }
        CodexStartupRequest::ClassifyLine { line } => {
            let mut resp = CodexStartupResponse::ok();
            resp.classification = Some(classify_stdout_line(&line));
            resp
        }
        CodexStartupRequest::ParseConfigRead {
            response,
            http_provider,
        } => match parse_config_read_response(&response, http_provider.as_deref()) {
            Ok(parsed) => {
                let mut resp = CodexStartupResponse::ok();
                resp.parsed_config = Some(parsed);
                resp
            }
            Err(message) => CodexStartupResponse::err(message),
        },
        CodexStartupRequest::DiagnoseFailure { input } => {
            let mut resp = CodexStartupResponse::ok();
            resp.diagnostic = Some(diagnose_startup_failure(&input));
            resp
        }
        CodexStartupRequest::ProbeStartup { request } => {
            let mut resp = CodexStartupResponse::ok();
            resp.probe = Some(run_codex_startup_probe(&request));
            resp
        }
    }
}

pub fn serve_runtime_codex_startup(
    mut reader: impl BufRead,
    mut writer: impl Write,
) -> io::Result<()> {
    let mut line = Vec::new();
    loop {
        line.clear();
        let mut limited = (&mut reader).take((MAX_CODEX_STARTUP_REQUEST_BYTES + 1) as u64);
        let n = limited.read_until(b'\n', &mut line)?;
        if n == 0 {
            break;
        }
        if n > MAX_CODEX_STARTUP_REQUEST_BYTES {
            // Drain remainder of the oversized line so framing stays synchronized.
            let mut drain = Vec::new();
            let _ = reader.read_until(b'\n', &mut drain);
            let resp = CodexStartupResponse::err("runtime-codex-startup request exceeds 4 MiB");
            serde_json::to_writer(&mut writer, &resp)?;
            writeln!(writer)?;
            writer.flush()?;
            continue;
        }
        let trimmed = match std::str::from_utf8(&line) {
            Ok(s) => s.trim(),
            Err(err) => {
                let resp = CodexStartupResponse::err(format!("invalid UTF-8 request: {err}"));
                serde_json::to_writer(&mut writer, &resp)?;
                writeln!(writer)?;
                writer.flush()?;
                continue;
            }
        };
        if trimmed.is_empty() {
            continue;
        }
        let resp = match serde_json::from_str::<CodexStartupRequest>(trimmed) {
            Ok(req) => handle_codex_startup_request(req),
            Err(err) => CodexStartupResponse::err(format!("invalid codex-startup request: {err}")),
        };
        serde_json::to_writer(&mut writer, &resp)?;
        writeln!(writer)?;
        writer.flush()?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn serve_ndjson_roundtrip_handles_plan_and_parse() {
        let input = concat!(
            "{\"op\":\"plan_handshake\",\"isColdStart\":true,\"phase\":\"config_read\"}\n",
            "{\"op\":\"parse_config_read\",\"response\":{\"config\":{\"model\":\"gpt-5.4\"}},\"httpProvider\":\"dravion_openai_https\"}\n",
            "{\"op\":\"classify_line\",\"line\":\"WARN startup noise\"}\n"
        );
        let mut output = Vec::new();
        serve_runtime_codex_startup(io::Cursor::new(input.as_bytes()), &mut output)
            .expect("ndjson service succeeded");
        let text = String::from_utf8(output).expect("valid utf8");
        let lines: Vec<Value> = text
            .lines()
            .map(|l| serde_json::from_str(l).expect("valid json line"))
            .collect();
        assert_eq!(lines.len(), 3);
        assert_eq!(lines[0]["ok"], true);
        assert_eq!(lines[0]["plan"]["effectiveTimeoutMs"], 15_000);
        assert_eq!(lines[1]["ok"], true);
        assert_eq!(lines[1]["parsedConfig"]["resolvedProvider"], "dravion_openai_https");
        assert_eq!(lines[2]["ok"], true);
        assert_eq!(lines[2]["classification"]["kind"], "noise_line");
    }
}
