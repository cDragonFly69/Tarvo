//! Antigravity CLI quota windows. Adapted from Tavro's Pulse parser (Apache-2.0).
use chrono::DateTime;
use serde::{Deserialize, Serialize};
use std::io::{self, BufRead, Read, Write};

#[derive(Deserialize)]
struct Request {
    stdout: String,
}
#[derive(Deserialize)]
struct Envelope {
    status: String,
    command: Command,
}
#[derive(Deserialize)]
struct Command {
    name: String,
    data: Data,
}
#[derive(Deserialize)]
struct Data {
    groups: Vec<Group>,
}
#[derive(Deserialize)]
struct Group {
    name: String,
    buckets: Vec<Bucket>,
}
#[derive(Deserialize)]
struct Bucket {
    id: String,
    #[serde(default, deserialize_with = "present_name")]
    name: Option<String>,
    window: String,
    remaining_fraction: f64,
    reset_time: Option<String>,
}
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Window {
    name: String,
    used_percent: f64,
    window_minutes: u64,
    resets_at: Option<i64>,
    reset_description: (),
}

fn present_name<'de, D: serde::Deserializer<'de>>(
    deserializer: D,
) -> Result<Option<String>, D::Error> {
    String::deserialize(deserializer).map(Some)
}

fn minutes(window: &str) -> Option<u64> {
    let lower = window.to_ascii_lowercase();
    match lower.as_str() {
        "daily" => Some(1440),
        "weekly" => Some(10080),
        "monthly" => Some(43200),
        _ => {
            let (digits, factor) = if let Some(n) = lower.strip_suffix('h') {
                (n, 60)
            } else {
                (lower.strip_suffix('d')?, 1440)
            };
            if !digits.bytes().all(|b| b.is_ascii_digit()) {
                return None;
            }
            digits
                .parse::<u64>()
                .ok()?
                .checked_mul(factor)
                .filter(|v| (1..=9_007_199_254_740_991).contains(v))
        }
    }
}

fn decode(stdout: &str) -> Option<Vec<Window>> {
    let payload: Envelope = serde_json::from_str(stdout.trim()).ok()?;
    if payload.status != "SUCCESS" || payload.command.name != "usage" {
        return None;
    }
    let mut windows = Vec::new();
    let mut name_bytes = 0usize;
    for group in payload.command.data.groups {
        let prefix = group.name.trim();
        if prefix.is_empty() {
            return None;
        }
        let start = windows.len();
        for b in group.buckets {
            let label = b.name.as_deref().map(str::trim).unwrap_or(&b.window);
            if b.id.is_empty() || (b.name.is_some() && label.is_empty()) {
                return None;
            }
            let resets_at = match b.reset_time {
                Some(value) => Some(
                    DateTime::parse_from_rfc3339(&value)
                        .ok()?
                        .timestamp_millis(),
                )
                .filter(|t| *t > 0),
                None => None,
            };
            let Some(window_minutes) = minutes(&b.window) else {
                continue;
            };
            name_bytes += prefix.len() + label.len();
            if name_bytes > 1024 * 1024 {
                return None;
            }
            windows.push(Window {
                name: format!("{prefix} · {label}"),
                used_percent: ((1.0 - b.remaining_fraction) * 100.).clamp(0., 100.),
                window_minutes,
                resets_at,
                reset_description: (),
            });
        }
        windows[start..].sort_by_key(|b| b.window_minutes);
    }
    Some(windows)
}

#[derive(Serialize)]
struct Reply {
    ok: bool,
    buckets: Option<Vec<Window>>,
}

pub fn serve(mut reader: impl BufRead, mut writer: impl Write) -> io::Result<()> {
    const FRAME: u64 = 4 * 1024 * 1024;
    let mut buf = Vec::new();
    loop {
        buf.clear();
        let size = reader.by_ref().take(FRAME).read_until(b'\n', &mut buf)?;
        if size == 0 {
            return Ok(());
        }
        if size as u64 >= FRAME {
            return Err(io::Error::new(
                io::ErrorKind::InvalidData,
                "quota frame too large",
            ));
        }
        let buckets = serde_json::from_slice::<Request>(&buf)
            .ok()
            .and_then(|input| decode(&input.stdout));
        serde_json::to_writer(&mut writer, &Reply { ok: true, buckets })?;
        writer.write_all(b"\n")?;
        writer.flush()?;
    }
}

#[cfg(test)]
mod tests {
    use super::decode;
    #[test]
    fn windows_are_sorted_within_pool_and_invalid_dates_reject_the_envelope() {
        let data = r#"{"status":"SUCCESS","command":{"name":"usage","data":{"groups":[{"name":"Gemini","buckets":[{"id":"x","window":"weekly","remaining_fraction":0.75},{"id":"y","window":"5h","remaining_fraction":1,"reset_time":"1970-01-01T00:00:00Z"}]}]}}}"#;
        let rows = decode(data).unwrap();
        assert_eq!(rows[0].window_minutes, 300);
        assert_eq!(rows[0].resets_at, None);
        assert_eq!(rows[1].used_percent, 25.);
        assert!(decode(&data.replace("1970-01-01", "bad")).is_none());
    }
}
