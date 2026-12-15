use serde::{Deserialize, Serialize};
use std::cmp::Ordering;

pub const MAIN_RELEASE_REPO: &str = "cDragonFly69/Tarvo";
pub const HOURLY_RELEASE_REPO: &str = "stablyai/orca-hourly";
pub const DAILY_RELEASE_REPO: &str = "stablyai/orca-daily";
pub const ADHOC_RELEASE_REPO: &str = "stablyai/orca-adhoc";

pub const AUTO_UPDATE_CHECK_INTERVAL_MS: i64 = 24 * 60 * 60 * 1000;
const DELAYED_UPDATE_CLEAR_BUFFER_MS: i64 = 5 * 60 * 1000;
const MS_PER_DAY: f64 = 86_400_000.0;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum ReleaseChannel {
    Stable,
    Rc,
    Hourly,
    Daily,
    Adhoc,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TeamUpdatePolicy {
    #[serde(default)]
    pub org_ids: Vec<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub update_channel: Option<ReleaseChannel>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub update_delay_days: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub minimum_version: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub force_updates: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub force_update_delay_days: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub force_uses_member_delay: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub restart_deadline_hours: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub emergency: Option<bool>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TeamUpdateApproval {
    pub policy: Option<TeamUpdatePolicy>,
    pub tags: Vec<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum UpdateCheckVariant {
    Default,
    Perf,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ReleaseSelectionDecision {
    pub is_perf_check: bool,
    pub include_prerelease: bool,
    pub delay_days: f64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub minimum_version: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DatedReleaseTag {
    pub tag: String,
    pub version: String,
    pub released_at: Option<i64>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ApplyReleaseDelayResult {
    pub eligible: Vec<DatedReleaseTag>,
    pub held_release: Option<DatedReleaseTag>,
    pub eligible_tags: Vec<String>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
struct ParsedVersion {
    core: [String; 3],
    prerelease: Vec<String>,
}

pub fn normalize_tag_to_version(tag: &str) -> String {
    let trimmed = tag.trim();
    if let Some(rest) = trimmed.strip_prefix('v').or_else(|| trimmed.strip_prefix('V')) {
        rest.to_string()
    } else {
        trimmed.to_string()
    }
}

fn is_ascii_ident_char(b: u8) -> bool {
    b.is_ascii_alphanumeric() || b == b'-'
}

fn parse_version(value: &str) -> Option<ParsedVersion> {
    let normalized = normalize_tag_to_version(value);
    let without_build = match normalized.split_once('+') {
        Some((before, build)) => {
            if build.is_empty()
                || !build
                    .bytes()
                    .all(|b| is_ascii_ident_char(b) || b == b'.')
            {
                return None;
            }
            before
        }
        None => normalized.as_str(),
    };

    let (core_str, prerelease_str) = match without_build.split_once('-') {
        Some((c, p)) => {
            if p.is_empty() || !p.bytes().all(|b| is_ascii_ident_char(b) || b == b'.') {
                return None;
            }
            (c, Some(p))
        }
        None => (without_build, None),
    };

    let mut parts = core_str.split('.');
    let major = parts.next()?;
    let minor = parts.next()?;
    let patch = parts.next()?;
    if parts.next().is_some() {
        return None;
    }
    if [major, minor, patch]
        .iter()
        .any(|p| p.is_empty() || !p.bytes().all(|b| b.is_ascii_digit()))
    {
        return None;
    }

    let prerelease = match prerelease_str {
        Some(p) => p.split('.').map(str::to_string).collect(),
        None => Vec::new(),
    };

    Some(ParsedVersion {
        core: [major.to_string(), minor.to_string(), patch.to_string()],
        prerelease,
    })
}

pub fn is_valid_version(value: &str) -> bool {
    parse_version(value).is_some()
}

pub fn is_prerelease_version(value: &str) -> bool {
    parse_version(value).is_some_and(|p| !p.prerelease.is_empty())
}

fn compare_identifiers(left: &str, right: &str) -> i32 {
    let left_num = !left.is_empty() && left.bytes().all(|b| b.is_ascii_digit());
    let right_num = !right.is_empty() && right.bytes().all(|b| b.is_ascii_digit());
    if left_num && right_num {
        let l = left.trim_start_matches('0');
        let l = if l.is_empty() { "0" } else { l };
        let r = right.trim_start_matches('0');
        let r = if r.is_empty() { "0" } else { r };
        return match l.len().cmp(&r.len()).then_with(|| l.cmp(r)) {
            Ordering::Less => -1,
            Ordering::Equal => 0,
            Ordering::Greater => 1,
        };
    }
    if left_num {
        return -1;
    }
    if right_num {
        return 1;
    }
    match left.cmp(right) {
        Ordering::Less => -1,
        Ordering::Equal => 0,
        Ordering::Greater => 1,
    }
}

/// Compare two SemVer strings, returning `-1`, `0`, or `1`.
/// Matches `compareVersions` in `updater-fallback.ts` and `compareAppVersions` in `app-version.ts`.
pub fn compare_versions(left: &str, right: &str) -> i32 {
    let (Some(l), Some(r)) = (parse_version(left), parse_version(right)) else {
        return 0;
    };
    for i in 0..3 {
        let cmp = compare_identifiers(&l.core[i], &r.core[i]);
        if cmp != 0 {
            return cmp;
        }
    }
    match (l.prerelease.is_empty(), r.prerelease.is_empty()) {
        (true, true) => return 0,
        (true, false) => return 1,
        (false, true) => return -1,
        (false, false) => {}
    }
    let max_len = l.prerelease.len().max(r.prerelease.len());
    for i in 0..max_len {
        match (l.prerelease.get(i), r.prerelease.get(i)) {
            (None, _) => return -1,
            (_, None) => return 1,
            (Some(lp), Some(rp)) => {
                let cmp = compare_identifiers(lp, rp);
                if cmp != 0 {
                    return cmp;
                }
            }
        }
    }
    0
}

fn is_valid_calendar_date(year: i32, month: u32, day: u32, hour: u32, minute: u32, second: u32) -> bool {
    if !(1..=12).contains(&month) || !(1..=31).contains(&day) || hour > 23 || minute > 59 || second > 59 {
        return false;
    }
    let is_leap = (year % 4 == 0 && year % 100 != 0) || (year % 400 == 0);
    let max_day = match month {
        1 | 3 | 5 | 7 | 8 | 10 | 12 => 31,
        4 | 6 | 9 | 11 => 30,
        2 => if is_leap { 29 } else { 28 },
        _ => return false,
    };
    day <= max_day
}

fn has_valid_stamped_prerelease(version: &str, channel_prefix: &str, expected_digits: usize) -> bool {
    let Some(parsed) = parse_version(version) else {
        return false;
    };
    if parsed.prerelease.len() != 2 || parsed.prerelease[0] != channel_prefix {
        return false;
    }
    let stamp = &parsed.prerelease[1];
    if stamp.len() != expected_digits || !stamp.bytes().all(|b| b.is_ascii_digit()) {
        return false;
    }
    let year: i32 = stamp[0..4].parse().unwrap_or(0);
    let month: u32 = stamp[4..6].parse().unwrap_or(0);
    let day: u32 = stamp[6..8].parse().unwrap_or(0);
    let hour: u32 = stamp[8..10].parse().unwrap_or(99);
    let minute: u32 = stamp[10..12].parse().unwrap_or(99);
    let second: u32 = if expected_digits == 14 {
        stamp[12..14].parse().unwrap_or(99)
    } else {
        0
    };
    is_valid_calendar_date(year, month, day, hour, minute, second)
}

pub fn is_perf_prerelease_tag(tag: &str) -> bool {
    let Some(parsed) = parse_version(tag) else {
        return false;
    };
    parsed.prerelease.len() == 3
        && parsed.prerelease[0] == "rc"
        && !parsed.prerelease[1].is_empty()
        && parsed.prerelease[1].bytes().all(|b| b.is_ascii_digit())
        && parsed.prerelease[2] == "perf"
}

pub fn get_version_channel(version: &str) -> Option<ReleaseChannel> {
    let normalized = normalize_tag_to_version(version);
    let parsed = parse_version(&normalized)?;
    if parsed.prerelease.is_empty() {
        return Some(ReleaseChannel::Stable);
    }
    if has_valid_stamped_prerelease(&normalized, "hourly", 12) {
        return Some(ReleaseChannel::Hourly);
    }
    if has_valid_stamped_prerelease(&normalized, "daily", 12) {
        return Some(ReleaseChannel::Daily);
    }
    if has_valid_stamped_prerelease(&normalized, "adhoc", 14) {
        return Some(ReleaseChannel::Adhoc);
    }
    Some(ReleaseChannel::Rc)
}

pub fn has_dedicated_release_repo(channel: ReleaseChannel) -> bool {
    matches!(
        channel,
        ReleaseChannel::Hourly | ReleaseChannel::Daily | ReleaseChannel::Adhoc
    )
}

pub fn get_release_repo_for_channel(channel: ReleaseChannel) -> &'static str {
    match channel {
        ReleaseChannel::Stable | ReleaseChannel::Rc => MAIN_RELEASE_REPO,
        ReleaseChannel::Hourly => HOURLY_RELEASE_REPO,
        ReleaseChannel::Daily => DAILY_RELEASE_REPO,
        ReleaseChannel::Adhoc => ADHOC_RELEASE_REPO,
    }
}

pub fn is_channel_supported_on_platform(channel: ReleaseChannel, platform: &str) -> bool {
    if !has_dedicated_release_repo(channel) {
        return true;
    }
    matches!(platform, "darwin" | "win32")
}

pub fn requires_manual_dev_channel_install(
    platform: &str,
    running_channel: Option<ReleaseChannel>,
    target_channel: ReleaseChannel,
) -> bool {
    if platform != "win32" || !has_dedicated_release_repo(target_channel) {
        return false;
    }
    match running_channel {
        None => true,
        Some(ch) => !has_dedicated_release_repo(ch),
    }
}

pub fn get_platform_manifest_name(platform: &str, arch: &str) -> String {
    if platform == "darwin" {
        return "latest-mac.yml".to_string();
    }
    if platform == "linux" {
        if arch == "x64" {
            return "latest-linux.yml".to_string();
        }
        return format!("latest-linux-{arch}.yml");
    }
    "latest.yml".to_string()
}

pub fn manages_updates(policy: Option<&TeamUpdatePolicy>) -> bool {
    let Some(p) = policy else {
        return false;
    };
    p.update_channel.is_some()
        || p.update_delay_days.is_some()
        || p.minimum_version.is_some()
        || p.force_updates == Some(true)
}

pub fn same_team_update_policy(
    left: Option<&TeamUpdatePolicy>,
    right: Option<&TeamUpdatePolicy>,
) -> bool {
    match (left, right) {
        (None, None) => true,
        (Some(l), Some(r)) => l == r,
        (None, Some(r)) => {
            r.org_ids.is_empty()
                && r.update_channel.is_none()
                && r.update_delay_days.is_none()
                && r.minimum_version.is_none()
                && r.force_updates.is_none()
                && r.force_update_delay_days.is_none()
                && r.force_uses_member_delay.is_none()
                && r.restart_deadline_hours.is_none()
                && r.emergency.is_none()
        }
        (Some(l), None) => {
            l.org_ids.is_empty()
                && l.update_channel.is_none()
                && l.update_delay_days.is_none()
                && l.minimum_version.is_none()
                && l.force_updates.is_none()
                && l.force_update_delay_days.is_none()
                && l.force_uses_member_delay.is_none()
                && l.restart_deadline_hours.is_none()
                && l.emergency.is_none()
        }
    }
}

pub fn apply_emergency_update_floor(
    team: Option<TeamUpdatePolicy>,
    minimum: Option<&str>,
    current_version: &str,
) -> Option<TeamUpdatePolicy> {
    let team = team?;
    if team.org_ids.is_empty() || !is_valid_version(current_version) {
        return Some(team);
    }
    let Some(min_ver) = minimum else {
        return Some(team);
    };
    let channel = get_version_channel(min_ver);
    if !matches!(channel, Some(ReleaseChannel::Stable | ReleaseChannel::Rc))
        || compare_versions(current_version, min_ver) >= 0
    {
        return Some(team);
    }
    Some(TeamUpdatePolicy {
        org_ids: team.org_ids,
        update_channel: channel,
        update_delay_days: Some(0.0),
        minimum_version: Some(min_ver.to_string()),
        force_updates: None,
        force_update_delay_days: None,
        force_uses_member_delay: None,
        restart_deadline_hours: None,
        emergency: Some(true),
    })
}

pub fn required_minimum_version(
    policy: Option<&TeamUpdatePolicy>,
    current_version: &str,
) -> Option<String> {
    let minimum = policy?.minimum_version.as_deref()?;
    if is_valid_version(current_version) && compare_versions(current_version, minimum) < 0 {
        Some(minimum.to_string())
    } else {
        None
    }
}

pub fn requires_team_release(
    policy: Option<&TeamUpdatePolicy>,
    current_version: &str,
    version: &str,
) -> bool {
    let minimum = required_minimum_version(policy, current_version);
    let forced = policy.and_then(|p| p.force_updates) == Some(true);
    if (minimum.is_some() || forced) && compare_versions(version, current_version) > 0 {
        match minimum {
            None => true,
            Some(min_ver) => compare_versions(version, &min_ver) >= 0,
        }
    } else {
        false
    }
}

pub fn team_allows_update(
    policy: Option<&TeamUpdatePolicy>,
    approval: Option<&TeamUpdateApproval>,
    version: &str,
    routine_release: bool,
) -> bool {
    if !manages_updates(policy) {
        return true;
    }
    if !routine_release {
        return false;
    }
    let Some(app) = approval else {
        return false;
    };
    same_team_update_policy(app.policy.as_ref(), policy)
        && app
            .tags
            .iter()
            .any(|tag| normalize_tag_to_version(tag) == version)
}

pub fn release_selection_policy(
    team: Option<&TeamUpdatePolicy>,
    variant: UpdateCheckVariant,
    version: &str,
    include_prerelease: bool,
    member_channel: Option<ReleaseChannel>,
    ignore_delay: bool,
    member_delay_days: f64,
) -> ReleaseSelectionDecision {
    let is_perf_check = variant == UpdateCheckVariant::Perf && !manages_updates(team);
    let minimum_version = required_minimum_version(team, version);
    let forced = team.and_then(|p| p.force_updates) == Some(true);
    let uses_member_delay = if forced {
        team.and_then(|p| p.force_uses_member_delay) == Some(true)
            || team.and_then(|p| p.force_update_delay_days).is_none()
    } else {
        team.and_then(|p| p.update_delay_days).is_none()
            && !is_perf_check
            && (!ignore_delay || minimum_version.is_some())
    };

    let mut delay_days = if uses_member_delay { member_delay_days } else { 0.0 };
    if forced {
        let force_delay = team.and_then(|p| p.force_update_delay_days);
        if let Some(fd) = force_delay {
            delay_days = if uses_member_delay { delay_days.min(fd) } else { fd };
        }
    } else if let Some(team_delay) = team.and_then(|p| p.update_delay_days) {
        delay_days = team_delay.min(30.0);
    }
    if !delay_days.is_finite() || delay_days < 0.0 {
        delay_days = 0.0;
    }

    let channel_for_prerelease = match team.and_then(|p| p.update_channel) {
        Some(ReleaseChannel::Stable) => false,
        Some(ReleaseChannel::Rc) => true,
        _ => {
            is_perf_check
                || include_prerelease
                || is_prerelease_version(version)
                || ((forced || minimum_version.is_some())
                    && member_channel == Some(ReleaseChannel::Rc))
        }
    };

    ReleaseSelectionDecision {
        is_perf_check,
        include_prerelease: channel_for_prerelease,
        delay_days,
        minimum_version,
    }
}

pub fn is_release_old_enough(entry: &DatedReleaseTag, cutoff: i64) -> bool {
    entry.released_at.is_some_and(|ts| ts <= cutoff)
}

pub fn apply_release_delay(
    candidates: &[DatedReleaseTag],
    all_tags: &[DatedReleaseTag],
    current_version: &str,
    min_release_age_ms: i64,
    now: i64,
) -> ApplyReleaseDelayResult {
    let cutoff = now.saturating_sub(min_release_age_ms);
    let held_release = candidates
        .iter()
        .find(|entry| {
            compare_versions(&entry.version, current_version) > 0
                && !is_release_old_enough(entry, cutoff)
        })
        .cloned();
    let eligible: Vec<DatedReleaseTag> = candidates
        .iter()
        .filter(|entry| is_release_old_enough(entry, cutoff))
        .cloned()
        .collect();
    let eligible_tags: Vec<String> = all_tags
        .iter()
        .filter(|entry| is_release_old_enough(entry, cutoff))
        .map(|entry| entry.tag.clone())
        .collect();

    ApplyReleaseDelayResult {
        eligible,
        held_release,
        eligible_tags,
    }
}

pub fn get_delayed_update_wake_delay_ms(available_at_ms: i64, now: i64) -> Option<i64> {
    let until_cleared_ms = available_at_ms.saturating_sub(now);
    if until_cleared_ms >= AUTO_UPDATE_CHECK_INTERVAL_MS {
        return None;
    }
    Some(until_cleared_ms.max(0).saturating_add(DELAYED_UPDATE_CLEAR_BUFFER_MS))
}

pub fn update_delay_days_to_ms(delay_days: f64) -> i64 {
    if !delay_days.is_finite() || delay_days <= 0.0 {
        return 0;
    }
    (delay_days * MS_PER_DAY).round() as i64
}

pub fn is_github_release_transition_failure(normalized_message: &str) -> bool {
    normalized_message.contains("unable to find latest version on github")
        || normalized_message.contains("cannot find channel")
        || normalized_message.contains("latest.yml")
        || normalized_message.contains("latest-mac.yml")
        || normalized_message.contains("no published versions on github")
}

pub fn is_missing_update_manifest_failure(message: &str) -> bool {
    let normalized = message.to_lowercase();
    normalized.contains("404")
        && (normalized.contains("cannot find channel")
            || normalized.contains("latest.yml")
            || normalized.contains("latest-mac.yml")
            || normalized.contains("latest-linux.yml"))
}

pub fn is_release_assets_publishing_failure(message: &str) -> bool {
    message
        .to_lowercase()
        .contains("latest release assets are still publishing")
}

pub fn is_benign_check_failure(message: &str) -> bool {
    let normalized = message.to_lowercase();
    if normalized.contains("net::err_failed") {
        return true;
    }
    is_release_assets_publishing_failure(message)
        || is_github_release_transition_failure(&normalized)
        || normalized.contains("no published versions on github")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn compare_versions_matches_semver_and_large_prerelease_digits() {
        assert_eq!(compare_versions("2.1.0-rc.a.9", "2.1.0-rc.A.10"), 1);
        assert_eq!(compare_versions("v1.4.273", "1.4.272"), 1);
        assert_eq!(compare_versions("1.4.272", "1.4.272"), 0);
        assert_eq!(compare_versions("1.4.272-rc.1", "1.4.272"), -1);
        assert_eq!(
            compare_versions("1.0.0-9007199254740993", "1.0.0-9007199254740992"),
            1
        );
    }

    #[test]
    fn channel_detection_and_platform_gating_work() {
        assert_eq!(get_version_channel("1.4.217"), Some(ReleaseChannel::Stable));
        assert_eq!(get_version_channel("1.4.217-rc.1"), Some(ReleaseChannel::Rc));
        assert_eq!(
            get_version_channel("1.4.160-hourly.202607281400"),
            Some(ReleaseChannel::Hourly)
        );
        assert_eq!(
            get_version_channel("1.4.160-hourly.202602301400"),
            Some(ReleaseChannel::Rc)
        );
        assert!(is_channel_supported_on_platform(ReleaseChannel::Stable, "linux"));
        assert!(!is_channel_supported_on_platform(ReleaseChannel::Hourly, "linux"));
        assert!(requires_manual_dev_channel_install(
            "win32",
            Some(ReleaseChannel::Stable),
            ReleaseChannel::Hourly
        ));
        assert!(!requires_manual_dev_channel_install(
            "darwin",
            Some(ReleaseChannel::Stable),
            ReleaseChannel::Hourly
        ));
    }

    #[test]
    fn emergency_floor_and_release_selection_policy_match_ts_semantics() {
        let team = TeamUpdatePolicy {
            org_ids: vec!["org_a".to_string()],
            update_channel: Some(ReleaseChannel::Rc),
            update_delay_days: Some(30.0),
            minimum_version: Some("3.0.0".to_string()),
            force_updates: Some(true),
            force_update_delay_days: Some(21.0),
            force_uses_member_delay: None,
            restart_deadline_hours: None,
            emergency: None,
        };
        let emergency = apply_emergency_update_floor(Some(team.clone()), Some("2.0.0"), "1.9.0")
            .expect("emergency policy");
        assert_eq!(emergency.emergency, Some(true));
        assert_eq!(emergency.update_delay_days, Some(0.0));
        assert_eq!(emergency.update_channel, Some(ReleaseChannel::Stable));

        let decision = release_selection_policy(
            Some(&emergency),
            UpdateCheckVariant::Default,
            "1.9.0",
            true,
            Some(ReleaseChannel::Rc),
            false,
            7.0,
        );
        assert!(!decision.include_prerelease);
        assert_eq!(decision.delay_days, 0.0);
        assert_eq!(decision.minimum_version.as_deref(), Some("2.0.0"));
    }
}
