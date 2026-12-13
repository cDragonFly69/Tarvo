use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::io::{self, BufRead, Write};
use tavro_usage::{
    ConfiguredDefault, ModelCatalogListing, ModelOption, configured_catalog_choice,
    is_opencode_go_no_access, map_cursor_current_period_usage, map_cursor_legacy_request_quota,
    map_cursor_usage_summary, map_kimi_usage_response, merged_agent_model_catalog_models,
    normalize_and_dedupe_models, parse_antigravity_usage_stdout, parse_muse_usage_stdout,
    parse_opencode_go_billing_status, parse_opencode_go_usage_payload,
};

const MAX_REQUEST_LINE_BYTES: usize = 8 * 1024 * 1024;

#[derive(Debug, Deserialize)]
#[serde(tag = "op", rename_all = "camelCase")]
enum QuotaCatalogOp {
    ParseAntigravityUsage {
        stdout: String,
        #[serde(rename = "nowMs")]
        now_ms: f64,
    },
    ParseMuseUsage {
        stdout: String,
        #[serde(rename = "nowMs")]
        now_ms: f64,
    },
    ParseOpenCodeGoUsage {
        text: String,
    },
    ParseOpenCodeGoBilling {
        text: String,
    },
    IsOpenCodeGoNoAccess {
        text: String,
    },
    MapKimiUsage {
        payload: Value,
        #[serde(rename = "nowMs")]
        now_ms: f64,
    },
    MapCursorUsageSummary {
        payload: Value,
    },
    MapCursorCurrentPeriod {
        payload: Value,
    },
    MapCursorLegacyQuota {
        payload: Value,
    },
    NormalizeModelCatalog {
        models: Vec<ModelOption>,
    },
    MergeModelCatalog {
        discovered: Option<ModelCatalogListing>,
        live: Option<ModelCatalogListing>,
        configured: Option<ConfiguredDefault>,
        #[serde(default, rename = "modelSpecificEfforts")]
        model_specific_efforts: bool,
    },
    ConfiguredCatalogChoice {
        models: Vec<ModelOption>,
        #[serde(rename = "configuredModel")]
        configured_model: Option<String>,
    },
}

#[derive(Debug, Deserialize)]
struct RequestEnvelope {
    id: u64,
    #[serde(flatten)]
    op: QuotaCatalogOp,
}

#[derive(Debug, Serialize)]
struct ResponseEnvelope<T: Serialize> {
    id: u64,
    ok: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    result: Option<T>,
    #[serde(skip_serializing_if = "Option::is_none")]
    error: Option<String>,
}

fn handle_op(op: QuotaCatalogOp) -> Result<Value, String> {
    match op {
        QuotaCatalogOp::ParseAntigravityUsage { stdout, now_ms } => {
            serde_json::to_value(parse_antigravity_usage_stdout(&stdout, now_ms))
                .map_err(|e| e.to_string())
        }
        QuotaCatalogOp::ParseMuseUsage { stdout, now_ms } => {
            serde_json::to_value(parse_muse_usage_stdout(&stdout, now_ms))
                .map_err(|e| e.to_string())
        }
        QuotaCatalogOp::ParseOpenCodeGoUsage { text } => {
            serde_json::to_value(parse_opencode_go_usage_payload(&text))
                .map_err(|e| e.to_string())
        }
        QuotaCatalogOp::ParseOpenCodeGoBilling { text } => {
            serde_json::to_value(parse_opencode_go_billing_status(&text))
                .map_err(|e| e.to_string())
        }
        QuotaCatalogOp::IsOpenCodeGoNoAccess { text } => {
            Ok(Value::Bool(is_opencode_go_no_access(&text)))
        }
        QuotaCatalogOp::MapKimiUsage { payload, now_ms } => {
            serde_json::to_value(map_kimi_usage_response(&payload, now_ms))
                .map_err(|e| e.to_string())
        }
        QuotaCatalogOp::MapCursorUsageSummary { payload } => {
            serde_json::to_value(map_cursor_usage_summary(&payload)).map_err(|e| e.to_string())
        }
        QuotaCatalogOp::MapCursorCurrentPeriod { payload } => {
            serde_json::to_value(map_cursor_current_period_usage(&payload))
                .map_err(|e| e.to_string())
        }
        QuotaCatalogOp::MapCursorLegacyQuota { payload } => {
            serde_json::to_value(map_cursor_legacy_request_quota(&payload))
                .map_err(|e| e.to_string())
        }
        QuotaCatalogOp::NormalizeModelCatalog { models } => {
            serde_json::to_value(normalize_and_dedupe_models(models)).map_err(|e| e.to_string())
        }
        QuotaCatalogOp::MergeModelCatalog {
            discovered,
            live,
            configured,
            model_specific_efforts,
        } => serde_json::to_value(merged_agent_model_catalog_models(
            discovered.as_ref(),
            live.as_ref(),
            configured.as_ref(),
            model_specific_efforts,
        ))
        .map_err(|e| e.to_string()),
        QuotaCatalogOp::ConfiguredCatalogChoice {
            models,
            configured_model,
        } => serde_json::to_value(configured_catalog_choice(
            &models,
            configured_model.as_deref(),
        ))
        .map_err(|e| e.to_string()),
    }
}

pub fn serve<R: BufRead, W: Write>(mut reader: R, writer: &mut W) -> io::Result<()> {
    let mut buf = Vec::with_capacity(4096);
    loop {
        buf.clear();
        let bytes_read = read_bounded_line(&mut reader, &mut buf, MAX_REQUEST_LINE_BYTES)?;
        if bytes_read == 0 {
            break;
        }
        let line = std::str::from_utf8(&buf)
            .map_err(|_| io::Error::new(io::ErrorKind::InvalidData, "invalid UTF-8 request"))?;
        let trimmed = line.trim_end_matches(['\r', '\n']);
        if trimmed.is_empty() {
            continue;
        }
        match serde_json::from_str::<RequestEnvelope>(trimmed) {
            Ok(req) => {
                let id = req.id;
                match handle_op(req.op) {
                    Ok(result) => {
                        let resp = ResponseEnvelope {
                            id,
                            ok: true,
                            result: Some(result),
                            error: None,
                        };
                        serde_json::to_writer(&mut *writer, &resp)?;
                    }
                    Err(err) => {
                        let resp: ResponseEnvelope<Value> = ResponseEnvelope {
                            id,
                            ok: false,
                            result: None,
                            error: Some(err),
                        };
                        serde_json::to_writer(&mut *writer, &resp)?;
                    }
                }
            }
            Err(err) => {
                let id = serde_json::from_str::<Value>(trimmed)
                    .ok()
                    .and_then(|v| v.get("id").and_then(|id| id.as_u64()))
                    .unwrap_or(0);
                let resp: ResponseEnvelope<Value> = ResponseEnvelope {
                    id,
                    ok: false,
                    result: None,
                    error: Some(format!("invalid quota-and-catalog request: {err}")),
                };
                serde_json::to_writer(&mut *writer, &resp)?;
            }
        }
        writer.write_all(b"\n")?;
        writer.flush()?;
    }
    Ok(())
}

fn read_bounded_line<R: BufRead>(
    reader: &mut R,
    out: &mut Vec<u8>,
    max_bytes: usize,
) -> io::Result<usize> {
    let mut total = 0usize;
    loop {
        let available = reader.fill_buf()?;
        if available.is_empty() {
            return Ok(total);
        }
        let newline_pos = available.iter().position(|&b| b == b'\n');
        let take = newline_pos.map_or(available.len(), |idx| idx + 1);
        if total + take > max_bytes {
            return Err(io::Error::new(
                io::ErrorKind::InvalidData,
                "quota-and-catalog request exceeded max line size",
            ));
        }
        out.extend_from_slice(&available[..take]);
        reader.consume(take);
        total += take;
        if newline_pos.is_some() {
            return Ok(total);
        }
    }
}
