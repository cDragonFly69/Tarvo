use serde::{Deserialize, Serialize};
use std::fs::{self, File};
use std::io::{self, Read, Write};
use std::path::Path;

#[cfg(unix)]
use std::os::unix::fs::PermissionsExt;

pub const DEFAULT_CHECKPOINT_MAX_BYTES: usize = 16 * 1024 * 1024;
pub const HARD_MAX_CHECKPOINT_BYTES: usize = 32 * 1024 * 1024;
pub const PRIVATE_FILE_MODE: u32 = 0o600;
const LOG_MAGIC: &[u8; 4] = b"OCKL";
const LOG_FORMAT_VERSION: u8 = 1;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TerminalModes {
    pub bracketed_paste: bool,
    pub mouse_tracking: bool,
    pub application_cursor: bool,
    pub alternate_screen: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub mouse_tracking_mode: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub sgr_mouse_mode: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub sgr_mouse_pixels_mode: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub kitty_keyboard_flags: Option<u32>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TerminalCheckpointFile {
    pub snapshot_ansi: String,
    pub scrollback_ansi: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub osc_links: Option<Vec<serde_json::Value>>,
    pub rehydrate_sequences: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub pending_escape_tail_ansi: Option<String>,
    pub cwd: Option<String>,
    pub cols: u32,
    pub rows: u32,
    pub modes: TerminalModes,
    pub scrollback_lines: u64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub last_title: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub terminal_owner: Option<serde_json::Value>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub generation: Option<u32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub pending_output_seq: Option<u64>,
    pub checkpointed_at: String,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(tag = "status", rename_all = "snake_case")]
pub enum CheckpointReadOutcome {
    Missing,
    Readable { checkpoint: Box<TerminalCheckpointFile> },
    Unreadable { reason: String },
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CheckpointWriteOutcome {
    pub bytes_written: usize,
    pub generation: u32,
}

pub fn encode_log_header(generation: u32) -> [u8; 9] {
    let mut header = [0u8; 9];
    header[0..4].copy_from_slice(LOG_MAGIC);
    header[4] = LOG_FORMAT_VERSION;
    header[5..9].copy_from_slice(&generation.to_le_bytes());
    header
}

pub fn decode_log_header(bytes: &[u8]) -> Option<u32> {
    if bytes.len() < 9 || &bytes[0..4] != LOG_MAGIC || bytes[4] != LOG_FORMAT_VERSION {
        return None;
    }
    Some(u32::from_le_bytes([bytes[5], bytes[6], bytes[7], bytes[8]]))
}

pub fn validate_checkpoint(checkpoint: &TerminalCheckpointFile) -> Result<(), String> {
    if checkpoint.cols == 0 || checkpoint.rows == 0 {
        return Err("checkpoint cols and rows must be positive".to_string());
    }
    if let Some(ref mode) = checkpoint.modes.mouse_tracking_mode
        && !matches!(mode.as_str(), "none" | "x10" | "vt200" | "drag" | "any")
    {
        return Err(format!("invalid mouseTrackingMode: {mode}"));
    }
    Ok(())
}

pub fn write_checkpoint_atomic(
    checkpoint_path: &Path,
    log_path: Option<&Path>,
    checkpoint: &TerminalCheckpointFile,
    max_bytes: Option<usize>,
) -> Result<CheckpointWriteOutcome, String> {
    validate_checkpoint(checkpoint)?;
    let limit = max_bytes
        .unwrap_or(DEFAULT_CHECKPOINT_MAX_BYTES)
        .clamp(1024, HARD_MAX_CHECKPOINT_BYTES);
    let serialized = serde_json::to_string(checkpoint)
        .map_err(|err| format!("failed to serialize checkpoint: {err}"))?;
    if serialized.len() > limit {
        return Err(format!(
            "serialized checkpoint ({} bytes) exceeds limit ({limit} bytes)",
            serialized.len()
        ));
    }

    if let Some(parent) = checkpoint_path.parent() {
        fs::create_dir_all(parent)
            .map_err(|err| format!("failed to create checkpoint dir: {err}"))?;
    }

    let tmp_path = checkpoint_path.with_file_name(format!(
        "{}.tmp",
        checkpoint_path
            .file_name()
            .and_then(|s| s.to_str())
            .unwrap_or("checkpoint.json")
    ));

    write_private_bytes(&tmp_path, serialized.as_bytes())
        .map_err(|err| format!("failed to write tmp checkpoint: {err}"))?;
    fs::rename(&tmp_path, checkpoint_path)
        .map_err(|err| format!("failed to rename checkpoint: {err}"))?;

    let generation = checkpoint.generation.unwrap_or(1);
    if let Some(log_path) = log_path {
        let header = encode_log_header(generation);
        write_private_bytes(log_path, &header)
            .map_err(|err| format!("failed to write output.log header: {err}"))?;
    }

    Ok(CheckpointWriteOutcome {
        bytes_written: serialized.len(),
        generation,
    })
}

pub fn read_checkpoint(checkpoint_path: &Path, max_bytes: Option<usize>) -> CheckpointReadOutcome {
    let limit = max_bytes
        .unwrap_or(DEFAULT_CHECKPOINT_MAX_BYTES)
        .clamp(1024, HARD_MAX_CHECKPOINT_BYTES);
    let mut file = match File::open(checkpoint_path) {
        Ok(f) => f,
        Err(err) if err.kind() == io::ErrorKind::NotFound => {
            return CheckpointReadOutcome::Missing;
        }
        Err(err) => {
            return CheckpointReadOutcome::Unreadable {
                reason: format!("failed to open checkpoint: {err}"),
            };
        }
    };

    if let Ok(meta) = file.metadata()
        && meta.len() > limit as u64
    {
        return CheckpointReadOutcome::Unreadable {
            reason: format!(
                "checkpoint file size ({} bytes) exceeds limit ({limit} bytes)",
                meta.len()
            ),
        };
    }

    let mut buf = Vec::new();
    if let Err(err) = io::Read::by_ref(&mut file)
        .take((limit as u64).saturating_add(1))
        .read_to_end(&mut buf)
    {
        return CheckpointReadOutcome::Unreadable {
            reason: format!("failed to read checkpoint: {err}"),
        };
    }
    if buf.len() > limit {
        return CheckpointReadOutcome::Unreadable {
            reason: format!("checkpoint exceeded limit ({limit} bytes)"),
        };
    }

    match serde_json::from_slice::<TerminalCheckpointFile>(&buf) {
        Ok(checkpoint) => match validate_checkpoint(&checkpoint) {
            Ok(()) => CheckpointReadOutcome::Readable {
                checkpoint: Box::new(checkpoint),
            },
            Err(reason) => CheckpointReadOutcome::Unreadable { reason },
        },
        Err(err) => CheckpointReadOutcome::Unreadable {
            reason: format!("invalid checkpoint json: {err}"),
        },
    }
}

fn write_private_bytes(path: &Path, bytes: &[u8]) -> io::Result<()> {
    let mut file = File::create(path)?;
    file.write_all(bytes)?;
    file.flush()?;
    #[cfg(unix)]
    {
        let mut perms = file.metadata()?.permissions();
        perms.set_mode(PRIVATE_FILE_MODE);
        fs::set_permissions(path, perms)?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::tempdir;

    fn sample_checkpoint() -> TerminalCheckpointFile {
        TerminalCheckpointFile {
            snapshot_ansi: "\x1b[2Jhello".to_string(),
            scrollback_ansi: "line1\r\nline2\r\n".to_string(),
            osc_links: None,
            rehydrate_sequences: "\x1b[?2004h".to_string(),
            pending_escape_tail_ansi: None,
            cwd: Some("/tmp/project".to_string()),
            cols: 120,
            rows: 40,
            modes: TerminalModes {
                bracketed_paste: true,
                mouse_tracking: false,
                application_cursor: false,
                alternate_screen: false,
                mouse_tracking_mode: Some("none".to_string()),
                sgr_mouse_mode: Some(false),
                sgr_mouse_pixels_mode: Some(false),
                kitty_keyboard_flags: Some(0),
            },
            scrollback_lines: 2,
            last_title: Some("zsh".to_string()),
            terminal_owner: None,
            generation: Some(3),
            pending_output_seq: Some(42),
            checkpointed_at: "2026-12-14T00:00:00.000Z".to_string(),
        }
    }

    #[test]
    fn write_and_read_checkpoint_roundtrip_updates_log_header() {
        let dir = tempdir().unwrap();
        let cp_path = dir.path().join("checkpoint.json");
        let log_path = dir.path().join("output.log");
        let cp = sample_checkpoint();

        let written = write_checkpoint_atomic(&cp_path, Some(&log_path), &cp, None).unwrap();
        assert_eq!(written.generation, 3);
        assert!(written.bytes_written > 0);
        assert!(!dir.path().join("checkpoint.json.tmp").exists());

        let log_bytes = fs::read(&log_path).unwrap();
        assert_eq!(decode_log_header(&log_bytes), Some(3));

        match read_checkpoint(&cp_path, None) {
            CheckpointReadOutcome::Readable { checkpoint } => {
                assert_eq!(*checkpoint, cp);
            }
            other => panic!("expected Readable, got {other:?}"),
        }
    }

    #[test]
    fn missing_and_oversized_checkpoints_are_explicit() {
        let dir = tempdir().unwrap();
        let missing = dir.path().join("missing.json");
        assert_eq!(read_checkpoint(&missing, None), CheckpointReadOutcome::Missing);

        let cp_path = dir.path().join("oversized.json");
        let mut cp = sample_checkpoint();
        cp.scrollback_ansi = "a".repeat(2048);
        let err = write_checkpoint_atomic(&cp_path, None, &cp, Some(1024)).unwrap_err();
        assert!(err.contains("exceeds limit"));
    }
}
