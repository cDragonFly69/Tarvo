// Bounded stdin/stdout NDJSON protocol for Antigravity external DB and journal usage scans.

mod compact_output;

use crate::{
    UsageError,
    antigravity_dedupe::{PendingAntigravityDatabase, resolve_antigravity_candidates},
    antigravity_journal::{JournalScanOutput, scan_antigravity_journal},
    antigravity_models::{AntigravityDatabaseData, AntigravityUsageFile, UsageCandidate},
    antigravity_sqlite::read_antigravity_database,
};
use serde::{Deserialize, Serialize};
use std::{
    collections::{BTreeMap, HashMap},
    io::{BufRead, Write},
    path::PathBuf,
};

const MAX_FRAME_BYTES: usize = 8 * 1024 * 1024;

#[derive(Deserialize)]
#[serde(tag = "op", rename_all = "camelCase")]
enum RequestFrame {
    ExternalStart {
        encoding: compact_output::Encoding,
    },
    #[serde(rename_all = "camelCase")]
    ReadDb {
        index: usize,
        root: String,
        path: String,
        session_id: String,
        fallback_timestamp: f64,
        #[serde(default)]
        return_cache_data: bool,
    },
    #[serde(rename_all = "camelCase")]
    CachedDbStart {
        index: usize,
        root: String,
        path: String,
        models: Vec<(u64, Option<String>)>,
    },
    #[serde(rename_all = "camelCase")]
    CachedDbCandidates {
        index: usize,
        candidates: Vec<UsageCandidate>,
    },
    #[serde(rename_all = "camelCase")]
    JournalStart {
        db_path: String,
    },
    #[serde(rename_all = "camelCase")]
    JournalKnown {
        stamps: Vec<(String, String)>,
    },
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct ReadDbOutcome {
    index: usize,
    ok: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    data: Option<Option<AntigravityDatabaseData>>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct ExternalResponse {
    kind: &'static str,
    read_results: Vec<ReadDbOutcome>,
    files: Vec<AntigravityUsageFile>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct JournalResponse {
    kind: &'static str,
    #[serde(flatten)]
    output: JournalScanOutput,
}

enum Mode {
    Unset,
    External,
    Journal,
}

fn read_bounded_line<R: BufRead>(
    reader: &mut R,
    buf: &mut Vec<u8>,
    line_num: usize,
) -> Result<bool, UsageError> {
    buf.clear();
    let mut total = 0usize;
    loop {
        let available = reader.fill_buf()?;
        if available.is_empty() {
            return if total == 0 {
                Ok(false)
            } else {
                Err(UsageError::InvalidLine {
                    line: line_num,
                    message: "truncated Antigravity request frame".into(),
                })
            };
        }
        if let Some(pos) = memchr::memchr(b'\n', available) {
            let take = pos + 1;
            if total + take > MAX_FRAME_BYTES {
                return Err(UsageError::InvalidLine {
                    line: line_num,
                    message: "Antigravity request frame exceeds 8 MiB".into(),
                });
            }
            buf.extend_from_slice(&available[..take]);
            reader.consume(take);
            return Ok(true);
        }
        let take = available.len();
        if total + take > MAX_FRAME_BYTES {
            return Err(UsageError::InvalidLine {
                line: line_num,
                message: "Antigravity request frame exceeds 8 MiB".into(),
            });
        }
        buf.extend_from_slice(available);
        total += take;
        reader.consume(take);
    }
}

pub fn serve_antigravity_usage<R: BufRead, W: Write>(
    mut reader: R,
    mut writer: W,
) -> Result<(), UsageError> {
    let mut mode = Mode::Unset;
    let mut pending_by_index: BTreeMap<usize, PendingAntigravityDatabase> = BTreeMap::new();
    let mut read_results: Vec<ReadDbOutcome> = Vec::new();
    let mut journal_db_path: Option<PathBuf> = None;
    let mut known_stamps: HashMap<String, String> = HashMap::new();
    let mut compact_bytes = None;
    let mut compact_count = 0;

    let mut line_buf = Vec::with_capacity(4096);
    let mut line_num = 0usize;
    while read_bounded_line(&mut reader, &mut line_buf, line_num + 1)? {
        line_num += 1;
        let frame: RequestFrame =
            serde_json::from_slice(&line_buf).map_err(|error| UsageError::InvalidLine {
                line: line_num,
                message: error.to_string(),
            })?;
        match frame {
            RequestFrame::ExternalStart {
                encoding: compact_output::Encoding::CompactV1,
            } => {
                if !matches!(mode, Mode::Unset) {
                    return Err(UsageError::InvalidLine {
                        line: line_num,
                        message: "ExternalStart must be the first frame".into(),
                    });
                }
                mode = Mode::External;
                let mut bytes = compact_output::ResponseBuffer::new();
                bytes.write_all(
                    b"{\"kind\":\"external\",\"encoding\":\"compact-v1\",\"readResults\":[",
                )?;
                compact_bytes = Some(bytes);
            }
            RequestFrame::ReadDb {
                index,
                root,
                path,
                session_id,
                fallback_timestamp,
                return_cache_data,
            } => {
                if matches!(mode, Mode::Journal) {
                    return Err(UsageError::InvalidLine {
                        line: line_num,
                        message: "Cannot mix external DB and journal frames".into(),
                    });
                }
                mode = Mode::External;
                if !fallback_timestamp.is_finite() {
                    return Err(UsageError::InvalidLine {
                        line: line_num,
                        message: "Invalid fallbackTimestamp".into(),
                    });
                }
                let result = read_antigravity_database(
                    PathBuf::from(&path).as_path(),
                    &session_id,
                    fallback_timestamp,
                );
                let data = if return_cache_data {
                    result.as_ref().ok().map(|data| data.as_ref())
                } else {
                    None
                };
                if let Some(bytes) = &mut compact_bytes {
                    // Retain encoded cache bytes until EOF; the host rejects early stdout.
                    compact_output::write_outcome(
                        bytes,
                        &mut compact_count,
                        index,
                        result.is_ok(),
                        data,
                    )?;
                } else {
                    read_results.push(ReadDbOutcome {
                        index,
                        ok: result.is_ok(),
                        data: data.map(|data| data.cloned()),
                    });
                }
                if let Ok(Some(data)) = result {
                    pending_by_index.insert(index, PendingAntigravityDatabase { root, path, data });
                }
            }
            RequestFrame::CachedDbStart {
                index,
                root,
                path,
                models,
            } => {
                if matches!(mode, Mode::Journal) {
                    return Err(UsageError::InvalidLine {
                        line: line_num,
                        message: "Cannot mix external DB and journal frames".into(),
                    });
                }
                mode = Mode::External;
                pending_by_index.insert(
                    index,
                    PendingAntigravityDatabase {
                        root,
                        path,
                        data: AntigravityDatabaseData {
                            candidates: Vec::new(),
                            models,
                        },
                    },
                );
            }
            RequestFrame::CachedDbCandidates { index, candidates } => {
                if !matches!(mode, Mode::External) {
                    return Err(UsageError::InvalidLine {
                        line: line_num,
                        message: "CachedDbCandidates requires external mode".into(),
                    });
                }
                let entry =
                    pending_by_index
                        .get_mut(&index)
                        .ok_or_else(|| UsageError::InvalidLine {
                            line: line_num,
                            message: "CachedDbCandidates for unknown index".into(),
                        })?;
                entry.data.candidates.extend(candidates);
            }
            RequestFrame::JournalStart { db_path } => {
                if matches!(mode, Mode::External) || journal_db_path.is_some() {
                    return Err(UsageError::InvalidLine {
                        line: line_num,
                        message: "Unexpected JournalStart frame".into(),
                    });
                }
                mode = Mode::Journal;
                journal_db_path = Some(PathBuf::from(db_path));
            }
            RequestFrame::JournalKnown { stamps } => {
                if !matches!(mode, Mode::Journal) {
                    return Err(UsageError::InvalidLine {
                        line: line_num,
                        message: "JournalKnown requires JournalStart first".into(),
                    });
                }
                for (session_id, stamp) in stamps {
                    known_stamps.insert(session_id, stamp);
                }
            }
        }
    }

    match mode {
        Mode::Unset | Mode::External => {
            let pending: Vec<PendingAntigravityDatabase> = pending_by_index.into_values().collect();
            let files = resolve_antigravity_candidates(pending);
            if let Some(bytes) = compact_bytes {
                writer.write_all(bytes.as_slice())?;
                writer.write_all(b"],\"files\":")?;
                serde_json::to_writer(&mut writer, &compact_output::Files(&files))
                    .map_err(|error| UsageError::InvalidEvent(error.to_string()))?;
                writer.write_all(b"}")?;
            } else {
                serde_json::to_writer(
                    &mut writer,
                    &ExternalResponse {
                        kind: "external",
                        read_results,
                        files,
                    },
                )
                .map_err(|e| UsageError::InvalidEvent(e.to_string()))?;
            }
        }
        Mode::Journal => {
            let db_path = journal_db_path
                .ok_or_else(|| UsageError::InvalidEvent("Missing journal dbPath".into()))?;
            let output = scan_antigravity_journal(&db_path, &known_stamps)?;
            serde_json::to_writer(
                &mut writer,
                &JournalResponse {
                    kind: "journal",
                    output,
                },
            )
            .map_err(|e| UsageError::InvalidEvent(e.to_string()))?;
        }
    }
    writeln!(writer)?;
    writer.flush()?;
    Ok(())
}
