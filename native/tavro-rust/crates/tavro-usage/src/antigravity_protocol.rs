// Bounded stdin/stdout NDJSON protocol for Antigravity external DB and journal usage scans.

use crate::{
    UsageError,
    antigravity_dedupe::{PendingAntigravityDatabase, resolve_antigravity_candidates},
    antigravity_journal::{JournalScanOutput, scan_antigravity_journal},
    antigravity_models::{AntigravityDatabaseData, AntigravityUsageRecord, UsageCandidate},
    antigravity_sqlite::read_antigravity_database,
};
use serde::{Deserialize, Serialize};
use std::{
    collections::{BTreeMap, HashMap},
    io::{BufRead, Write},
    path::PathBuf,
    sync::atomic::{AtomicUsize, Ordering},
};

const MAX_FRAME_BYTES: usize = 8 * 1024 * 1024;
const BINARY_RESPONSE_MAGIC: &[u8; 4] = b"TAG\x01";

#[derive(Deserialize)]
#[serde(tag = "op", rename_all = "camelCase")]
enum RequestFrame {
    #[serde(rename_all = "camelCase")]
    Config { format: String },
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
    JournalStart { db_path: String },
    #[serde(rename_all = "camelCase")]
    JournalKnown { stamps: Vec<(String, String)> },
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct ReadDbOutcomeRef<'a> {
    index: usize,
    ok: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    data: Option<Option<&'a AntigravityDatabaseData>>,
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

struct ReadDbJob {
    index: usize,
    root: String,
    path: String,
    session_id: String,
    fallback_timestamp: f64,
    return_cache_data: bool,
}

struct ReadOutcomeMeta {
    index: usize,
    ok: bool,
    return_cache_data: bool,
    has_pending: bool,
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

struct StringTable {
    strings: Vec<String>,
    index_by_value: HashMap<String, usize>,
}

impl StringTable {
    fn new() -> Self {
        Self {
            strings: Vec::with_capacity(64),
            index_by_value: HashMap::with_capacity(64),
        }
    }

    fn intern(&mut self, value: &str) -> usize {
        if let Some(&idx) = self.index_by_value.get(value) {
            return idx;
        }
        let idx = self.strings.len();
        let owned = value.to_string();
        self.strings.push(owned.clone());
        self.index_by_value.insert(owned, idx);
        idx
    }
}

#[inline]
fn write_uvarint(out: &mut Vec<u8>, mut value: u64) {
    while value >= 0x80 {
        out.push(((value as u8) & 0x7f) | 0x80);
        value >>= 7;
    }
    out.push(value as u8);
}

#[inline]
fn encode_record(out: &mut Vec<u8>, strings: &mut StringTable, record: &AntigravityUsageRecord) {
    let session_idx = strings.intern(&record.session_id) as u64;
    let model_idx = strings.intern(&record.model) as u64;
    let rate_model_idx = record
        .rate_model
        .as_deref()
        .map_or(0, |s| (strings.intern(s) as u64) + 1);
    write_uvarint(out, session_idx);
    out.extend_from_slice(&record.timestamp_ms.to_le_bytes());
    write_uvarint(out, model_idx);
    write_uvarint(out, rate_model_idx);
    write_uvarint(out, record.totals.uncached_input_tokens);
    write_uvarint(out, record.totals.cached_input_tokens);
    write_uvarint(out, record.totals.cache_creation_tokens);
    write_uvarint(out, record.totals.output_tokens);
    write_uvarint(out, record.totals.reasoning_tokens);
    let flags = u8::from(record.reported_cost_usd.is_some())
        | (u8::from(record.dedupe_key.is_some()) << 1);
    out.push(flags);
    if let Some(cost) = record.reported_cost_usd {
        out.extend_from_slice(&cost.to_le_bytes());
    }
    if let Some(ref dk) = record.dedupe_key {
        let dk_idx = strings.intern(dk) as u64;
        write_uvarint(out, dk_idx);
    }
}

fn execute_read_jobs(jobs: Vec<ReadDbJob>) -> Vec<(ReadDbJob, Result<Option<AntigravityDatabaseData>, UsageError>)> {
    if jobs.len() < 4 {
        return jobs
            .into_iter()
            .map(|job| {
                let res = read_antigravity_database(
                    PathBuf::from(&job.path).as_path(),
                    &job.session_id,
                    job.fallback_timestamp,
                );
                (job, res)
            })
            .collect();
    }
    let threads = std::thread::available_parallelism()
        .map_or(2, |n| n.get())
        .clamp(1, 4)
        .min(jobs.len());
    if threads <= 1 {
        return jobs
            .into_iter()
            .map(|job| {
                let res = read_antigravity_database(
                    PathBuf::from(&job.path).as_path(),
                    &job.session_id,
                    job.fallback_timestamp,
                );
                (job, res)
            })
            .collect();
    }

    let next_idx = AtomicUsize::new(0);
    let mut results: Vec<Option<Result<Option<AntigravityDatabaseData>, UsageError>>> =
        (0..jobs.len()).map(|_| None).collect();

    std::thread::scope(|scope| {
        let jobs_ref = &jobs;
        let next_ref = &next_idx;
        let mut handles = Vec::with_capacity(threads);
        for _ in 0..threads {
            handles.push(scope.spawn(move || {
                let mut local = Vec::new();
                loop {
                    let idx = next_ref.fetch_add(1, Ordering::Relaxed);
                    if idx >= jobs_ref.len() {
                        break;
                    }
                    let job = &jobs_ref[idx];
                    let res = read_antigravity_database(
                        PathBuf::from(&job.path).as_path(),
                        &job.session_id,
                        job.fallback_timestamp,
                    );
                    local.push((idx, res));
                }
                local
            }));
        }
        for handle in handles {
            if let Ok(local) = handle.join() {
                for (idx, res) in local {
                    results[idx] = Some(res);
                }
            }
        }
    });

    jobs.into_iter()
        .zip(results)
        .map(|(job, res)| {
            (
                job,
                res.unwrap_or_else(|| Err(UsageError::InvalidEvent("Antigravity reader worker panicked".into()))),
            )
        })
        .collect()
}

pub fn serve_antigravity_usage<R: BufRead, W: Write>(
    mut reader: R,
    mut writer: W,
) -> Result<(), UsageError> {
    let mut mode = Mode::Unset;
    let mut binary_response = false;
    let mut read_jobs: Vec<ReadDbJob> = Vec::new();
    let mut pending_by_index: BTreeMap<usize, PendingAntigravityDatabase> = BTreeMap::new();
    let mut journal_db_path: Option<PathBuf> = None;
    let mut known_stamps: HashMap<String, String> = HashMap::new();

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
            RequestFrame::Config { format } => {
                if format == "binary-v1" {
                    binary_response = true;
                } else {
                    return Err(UsageError::InvalidLine {
                        line: line_num,
                        message: format!("Unsupported Antigravity format: {format}"),
                    });
                }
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
                read_jobs.push(ReadDbJob {
                    index,
                    root,
                    path,
                    session_id,
                    fallback_timestamp,
                    return_cache_data,
                });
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
                let entry = pending_by_index.get_mut(&index).ok_or_else(|| {
                    UsageError::InvalidLine {
                        line: line_num,
                        message: "CachedDbCandidates for unknown index".into(),
                    }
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
            let mut outcome_meta: Vec<ReadOutcomeMeta> = Vec::with_capacity(read_jobs.len());
            for (job, res) in execute_read_jobs(read_jobs) {
                match res {
                    Ok(Some(data)) => {
                        outcome_meta.push(ReadOutcomeMeta {
                            index: job.index,
                            ok: true,
                            return_cache_data: job.return_cache_data,
                            has_pending: true,
                        });
                        pending_by_index.insert(
                            job.index,
                            PendingAntigravityDatabase {
                                root: job.root,
                                path: job.path,
                                data,
                            },
                        );
                    }
                    Ok(None) => {
                        outcome_meta.push(ReadOutcomeMeta {
                            index: job.index,
                            ok: true,
                            return_cache_data: job.return_cache_data,
                            has_pending: false,
                        });
                    }
                    Err(_) => {
                        outcome_meta.push(ReadOutcomeMeta {
                            index: job.index,
                            ok: false,
                            return_cache_data: false,
                            has_pending: false,
                        });
                    }
                }
            }

            if binary_response {
                let mut strings = StringTable::new();
                let mut body = Vec::with_capacity(64 * 1024);

                write_uvarint(&mut body, outcome_meta.len() as u64);
                for meta in &outcome_meta {
                    write_uvarint(&mut body, meta.index as u64);
                    let has_data = meta.return_cache_data;
                    let data_non_null = meta.has_pending;
                    let flags = u8::from(meta.ok)
                        | (u8::from(has_data) << 1)
                        | (u8::from(has_data && data_non_null) << 2);
                    body.push(flags);
                    if has_data && data_non_null {
                        let data = &pending_by_index[&meta.index].data;
                        write_uvarint(&mut body, data.models.len() as u64);
                        for (model_id, model_name) in &data.models {
                            write_uvarint(&mut body, *model_id);
                            let name_idx = model_name
                                .as_deref()
                                .map_or(0, |s| (strings.intern(s) as u64) + 1);
                            write_uvarint(&mut body, name_idx);
                        }
                        write_uvarint(&mut body, data.candidates.len() as u64);
                        for candidate in &data.candidates {
                            encode_record(&mut body, &mut strings, &candidate.record);
                            write_uvarint(&mut body, candidate.model_id);
                            body.push(candidate.model_quality);
                            body.push(candidate.timestamp_quality);
                            write_uvarint(&mut body, candidate.keys.len() as u64);
                            for key in &candidate.keys {
                                let k_idx = strings.intern(key) as u64;
                                write_uvarint(&mut body, k_idx);
                            }
                        }
                    }
                }

                let pending: Vec<PendingAntigravityDatabase> = pending_by_index.into_values().collect();
                let files = resolve_antigravity_candidates(pending);
                write_uvarint(&mut body, files.len() as u64);
                for file in &files {
                    let root_idx = strings.intern(&file.root) as u64;
                    let path_idx = strings.intern(&file.path) as u64;
                    write_uvarint(&mut body, root_idx);
                    write_uvarint(&mut body, path_idx);
                    write_uvarint(&mut body, file.records.len() as u64);
                    for record in &file.records {
                        encode_record(&mut body, &mut strings, record);
                    }
                }

                let mut header = Vec::with_capacity(4 + 1024);
                header.extend_from_slice(BINARY_RESPONSE_MAGIC);
                write_uvarint(&mut header, strings.strings.len() as u64);
                for s in &strings.strings {
                    write_uvarint(&mut header, s.len() as u64);
                    header.extend_from_slice(s.as_bytes());
                }
                writer.write_all(&header)?;
                writer.write_all(&body)?;
                writer.flush()?;
                return Ok(());
            }

            // JSON response path: borrow pending_by_index for readResults before consuming it.
            let mut json_bytes = Vec::with_capacity(64 * 1024);
            {
                let read_results: Vec<ReadDbOutcomeRef<'_>> = outcome_meta
                    .iter()
                    .map(|meta| ReadDbOutcomeRef {
                        index: meta.index,
                        ok: meta.ok,
                        data: if meta.return_cache_data {
                            if meta.has_pending {
                                Some(Some(&pending_by_index[&meta.index].data))
                            } else {
                                Some(None)
                            }
                        } else {
                            None
                        },
                    })
                    .collect();
                // Note: we can't call resolve_antigravity_candidates while borrowing pending_by_index,
                // so write JSON prefix or serialize read_results first?
                // Actually, serialize ReadDbOutcomeRef into json_bytes manually or write a two-field struct:
                json_bytes.extend_from_slice(b"{\"kind\":\"external\",\"readResults\":");
                serde_json::to_writer(&mut json_bytes, &read_results)
                    .map_err(|e| UsageError::InvalidEvent(e.to_string()))?;
            }
            let pending: Vec<PendingAntigravityDatabase> = pending_by_index.into_values().collect();
            let files = resolve_antigravity_candidates(pending);
            json_bytes.extend_from_slice(b",\"files\":");
            serde_json::to_writer(&mut json_bytes, &files)
                .map_err(|e| UsageError::InvalidEvent(e.to_string()))?;
            json_bytes.extend_from_slice(b"}\n");
            writer.write_all(&json_bytes)?;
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
            writeln!(writer)?;
        }
    }
    writer.flush()?;
    Ok(())
}
