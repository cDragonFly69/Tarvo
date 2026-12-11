// Quota contract adapted from Pulse, Copyright (c) 2026 qunqin24, Apache-2.0.
use chrono::DateTime;
use serde::{Deserialize, Serialize};

#[derive(Deserialize)]
struct Reply {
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

fn present_name<'de, D: serde::Deserializer<'de>>(input: D) -> Result<Option<String>, D::Error> {
    String::deserialize(input).map(Some)
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct QuotaBucket {
    name: String,
    used_percent: f64,
    window_minutes: u64,
    resets_at: Option<i64>,
}

fn window_minutes(window: &str) -> Option<u64> {
    let window = window.to_ascii_lowercase();
    match window.as_str() {
        "daily" => return Some(1440),
        "weekly" => return Some(10080),
        "monthly" => return Some(43200),
        _ => {}
    }
    let (count, multiplier) = if let Some(count) = window.strip_suffix('h') {
        (count, 60)
    } else {
        (window.strip_suffix('d')?, 1440)
    };
    if !count.bytes().all(|byte| byte.is_ascii_digit()) {
        return None;
    }
    let minutes = count.parse::<u64>().ok()?.checked_mul(multiplier)?;
    (minutes > 0 && minutes <= (1 << 53) - 1).then_some(minutes)
}

pub fn parse_antigravity_quota(raw: &str) -> Option<Vec<QuotaBucket>> {
    let reply: Reply = serde_json::from_str(raw).ok()?;
    if reply.status != "SUCCESS" || reply.command.name != "usage" {
        return None;
    }
    let mut output = Vec::new();
    for group in reply.command.data.groups {
        let group_name = group.name.trim();
        if group_name.is_empty() {
            return None;
        }
        let mut buckets = Vec::new();
        for bucket in group.buckets {
            let name = bucket.name.as_deref().map(str::trim);
            if bucket.id.is_empty() || name == Some("") || !bucket.remaining_fraction.is_finite() {
                return None;
            }
            let resets_at = match bucket.reset_time {
                Some(value) => Some(
                    DateTime::parse_from_rfc3339(&value)
                        .ok()?
                        .timestamp_millis(),
                )
                .filter(|stamp| *stamp > 0),
                None => None,
            };
            if let Some(minutes) = window_minutes(&bucket.window) {
                buckets.push(QuotaBucket {
                    name: format!("{group_name} · {}", name.unwrap_or(&bucket.window)),
                    used_percent: ((1.0 - bucket.remaining_fraction) * 100.0).clamp(0.0, 100.0),
                    window_minutes: minutes,
                    resets_at,
                });
            }
        }
        buckets.sort_by_key(|bucket| bucket.window_minutes);
        output.extend(buckets);
    }
    Some(output)
}
