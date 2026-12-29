use crate::updater_policy::{
    ReleaseChannel, TeamUpdateApproval, TeamUpdatePolicy, UpdateCheckVariant,
    apply_emergency_update_floor, apply_release_delay, compare_versions,
    get_platform_manifest_name, get_release_repo_for_channel, get_version_channel,
    has_dedicated_release_repo, is_benign_check_failure, is_channel_supported_on_platform,
    is_github_release_transition_failure, is_missing_update_manifest_failure,
    is_perf_prerelease_tag, is_prerelease_version, is_release_assets_publishing_failure,
    is_release_old_enough, is_valid_version, release_selection_policy,
    required_minimum_version, requires_manual_dev_channel_install, requires_team_release,
    team_allows_update, DatedReleaseTag, ReleaseSelectionDecision, ApplyReleaseDelayResult,
};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha512};
use std::io::{BufRead, Write};

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ManifestFileEntry {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub url: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub path: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub sha512: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub size: Option<u64>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ParsedUpdateManifest {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub version: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub release_date: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub path: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub sha512: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub minimum_macos_version: Option<String>,
    #[serde(default)]
    pub files: Vec<ManifestFileEntry>,
    pub asset_names: Vec<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct RawYamlManifest {
    version: Option<String>,
    release_date: Option<String>,
    path: Option<String>,
    sha512: Option<String>,
    minimum_macos_version: Option<String>,
    #[serde(default)]
    files: Vec<RawYamlManifestFile>,
}

#[derive(Debug, Deserialize)]
struct RawYamlManifestFile {
    url: Option<String>,
    path: Option<String>,
    sha512: Option<String>,
    size: Option<u64>,
}

pub fn parse_update_manifest(manifest_text: &str) -> Result<ParsedUpdateManifest, String> {
    let raw: RawYamlManifest = serde_yaml::from_str(manifest_text)
        .map_err(|e| format!("Failed to parse YAML update manifest: {e}"))?;
    let mut asset_names = Vec::new();
    let mut seen = std::collections::HashSet::new();
    let mut files = Vec::with_capacity(raw.files.len());

    for file in raw.files {
        let candidate = file
            .url
            .as_deref()
            .or(file.path.as_deref())
            .map(str::trim)
            .filter(|s| !s.is_empty());
        if let Some(name) = candidate
            && seen.insert(name.to_string())
        {
            asset_names.push(name.to_string());
        }
        files.push(ManifestFileEntry {
            url: file.url,
            path: file.path,
            sha512: file.sha512,
            size: file.size,
        });
    }

    if let Some(path) = raw.path.as_deref().map(str::trim).filter(|s| !s.is_empty())
        && seen.insert(path.to_string())
    {
        asset_names.push(path.to_string());
    }

    Ok(ParsedUpdateManifest {
        version: raw.version,
        release_date: raw.release_date,
        path: raw.path,
        sha512: raw.sha512,
        minimum_macos_version: raw.minimum_macos_version,
        files,
        asset_names,
    })
}

pub fn get_manifest_asset_names(manifest_text: &str) -> Result<Vec<String>, String> {
    Ok(parse_update_manifest(manifest_text)?.asset_names)
}

/// Decode a standard base64 string into bytes, returning `None` if any character
/// is outside the base64 alphabet or padding is invalid.
pub fn decode_base64_strict(input: &str) -> Option<Vec<u8>> {
    let trimmed = input.trim();
    if trimmed.is_empty() || !trimmed.len().is_multiple_of(4) {
        return None;
    }
    let bytes = trimmed.as_bytes();
    let (chunks, _) = bytes.as_chunks::<4>();
    let mut out = Vec::with_capacity(chunks.len() * 3);
    for (chunk_idx, chunk) in chunks.iter().enumerate() {
        let is_last = chunk_idx + 1 == chunks.len();
        let mut vals = [0u8; 4];
        let mut pad = 0usize;
        for i in 0..4 {
            let b = chunk[i];
            if b == b'=' {
                if !is_last || i < 2 {
                    return None;
                }
                pad += 1;
                vals[i] = 0;
            } else {
                if pad > 0 {
                    return None;
                }
                vals[i] = match b {
                    b'A'..=b'Z' => b - b'A',
                    b'a'..=b'z' => b - b'a' + 26,
                    b'0'..=b'9' => b - b'0' + 52,
                    b'+' => 62,
                    b'/' => 63,
                    _ => return None,
                };
            }
        }
        out.push((vals[0] << 2) | (vals[1] >> 4));
        if pad < 2 {
            out.push((vals[1] << 4) | (vals[2] >> 2));
        }
        if pad == 0 {
            out.push((vals[2] << 6) | vals[3]);
        }
    }
    Some(out)
}

pub fn is_valid_sha512_base64(digest: &str) -> bool {
    decode_base64_strict(digest).is_some_and(|bytes| bytes.len() == 64)
}

pub fn encode_base64(bytes: &[u8]) -> String {
    const TABLE: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut out = String::with_capacity(bytes.len().div_ceil(3) * 4);
    for chunk in bytes.chunks(3) {
        let b0 = chunk[0] as u32;
        let b1 = if chunk.len() > 1 { chunk[1] as u32 } else { 0 };
        let b2 = if chunk.len() > 2 { chunk[2] as u32 } else { 0 };
        let triple = (b0 << 16) | (b1 << 8) | b2;
        out.push(TABLE[((triple >> 18) & 0x3F) as usize] as char);
        out.push(TABLE[((triple >> 12) & 0x3F) as usize] as char);
        if chunk.len() > 1 {
            out.push(TABLE[((triple >> 6) & 0x3F) as usize] as char);
        } else {
            out.push('=');
        }
        if chunk.len() > 2 {
            out.push(TABLE[(triple & 0x3F) as usize] as char);
        } else {
            out.push('=');
        }
    }
    out
}

pub fn verify_file_sha512_base64(path: &std::path::Path, expected_base64: &str) -> Result<bool, String> {
    let Some(expected) = decode_base64_strict(expected_base64) else {
        return Ok(false);
    };
    if expected.len() != 64 {
        return Ok(false);
    }
    let mut file =
        std::fs::File::open(path).map_err(|e| format!("Failed to open {}: {e}", path.display()))?;
    let mut hasher = Sha512::new();
    std::io::copy(&mut file, &mut hasher)
        .map_err(|e| format!("Failed to hash {}: {e}", path.display()))?;
    let actual = hasher.finalize();
    Ok(actual.as_slice() == expected.as_slice())
}

fn percent_decode(input: &str) -> Option<String> {
    let bytes = input.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%' {
            if i + 2 >= bytes.len() {
                return None;
            }
            let hi = (bytes[i + 1] as char).to_digit(16)?;
            let lo = (bytes[i + 2] as char).to_digit(16)?;
            out.push(((hi << 4) | lo) as u8);
            i += 3;
        } else {
            out.push(bytes[i]);
            i += 1;
        }
    }
    String::from_utf8(out).ok()
}

pub(crate) fn extract_url_pathname(raw_url: &str) -> Option<String> {
    let without_query = raw_url.split(['?', '#']).next().unwrap_or(raw_url);
    let path_part = if let Some(idx) = without_query.find("://") {
        let rest = &without_query[idx + 3..];
        match rest.find('/') {
            Some(slash) => &rest[slash..],
            None => "/",
        }
    } else {
        without_query
    };
    percent_decode(path_part)
}

pub fn resolve_expected_sha512(
    files: &[ManifestFileEntry],
    downloaded_file: &str,
    package_extension: &str,
) -> Option<String> {
    // Runs as WebAssembly on Windows too, where `Path` would not split on a backslash.
    let target_name = downloaded_file
        .rsplit(['/', '\\'])
        .find(|part| !part.is_empty())?;
    let ext = if package_extension.starts_with('.') {
        package_extension.to_lowercase()
    } else {
        format!(".{}", package_extension.to_lowercase())
    };
    let mut resolved: Option<String> = None;
    for entry in files {
        let Some(url) = entry.url.as_deref() else {
            continue;
        };
        if url.is_empty() {
            continue;
        }
        let pathname = extract_url_pathname(url)?;
        if !pathname.to_lowercase().ends_with(&ext) {
            continue;
        }
        let basename = pathname.rsplit('/').next().unwrap_or(&pathname);
        if basename != target_name {
            continue;
        }
        let sha512 = entry.sha512.as_deref()?;
        if sha512.is_empty() {
            return None;
        }
        if let Some(prev) = &resolved
            && prev != sha512
        {
            return None;
        }
        resolved = Some(sha512.to_string());
    }
    resolved.filter(|s| is_valid_sha512_base64(s))
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum UpdateCheckAction {
    BlockedDisabled,
    NotAvailableUnpackaged,
    CheckLocal,
    CheckPinned,
    CheckFeed,
}

pub fn decide_update_check_action(
    updates_enabled: bool,
    is_packaged: bool,
    has_local_build: bool,
    has_pinned_build: bool,
) -> UpdateCheckAction {
    if !updates_enabled {
        return UpdateCheckAction::BlockedDisabled;
    }
    if !is_packaged {
        return UpdateCheckAction::NotAvailableUnpackaged;
    }
    if has_local_build {
        return UpdateCheckAction::CheckLocal;
    }
    if has_pinned_build {
        return UpdateCheckAction::CheckPinned;
    }
    UpdateCheckAction::CheckFeed
}

#[derive(Debug, Deserialize)]
#[serde(tag = "op", rename_all = "snake_case")]
pub enum UpdaterPolicyRequest {
    CompareVersions {
        left: String,
        right: String,
    },
    IsValidVersion {
        version: String,
    },
    IsPrereleaseVersion {
        version: String,
    },
    GetVersionChannel {
        version: String,
    },
    IsPerfPrereleaseTag {
        tag: String,
    },
    GetPlatformManifestName {
        platform: String,
        arch: String,
    },
    ChannelSupport {
        channel: ReleaseChannel,
        platform: String,
        #[serde(rename = "runningChannel")]
        running_channel: Option<ReleaseChannel>,
    },
    ApplyEmergencyFloor {
        team: Option<TeamUpdatePolicy>,
        minimum: Option<String>,
        #[serde(rename = "currentVersion")]
        current_version: String,
    },
    RequiredMinimumVersion {
        policy: Option<TeamUpdatePolicy>,
        #[serde(rename = "currentVersion")]
        current_version: String,
    },
    RequiresTeamRelease {
        policy: Option<TeamUpdatePolicy>,
        #[serde(rename = "currentVersion")]
        current_version: String,
        version: String,
    },
    TeamAllowsUpdate {
        policy: Option<TeamUpdatePolicy>,
        approval: Option<TeamUpdateApproval>,
        version: String,
        #[serde(rename = "routineRelease")]
        routine_release: bool,
    },
    ReleaseSelectionPolicy {
        team: Option<TeamUpdatePolicy>,
        variant: UpdateCheckVariant,
        version: String,
        #[serde(rename = "includePrerelease")]
        include_prerelease: bool,
        #[serde(rename = "memberChannel")]
        member_channel: Option<ReleaseChannel>,
        #[serde(rename = "ignoreDelay")]
        ignore_delay: bool,
        #[serde(rename = "memberDelayDays", default)]
        member_delay_days: f64,
    },
    ApplyReleaseDelay {
        candidates: Vec<DatedReleaseTag>,
        #[serde(rename = "allTags")]
        all_tags: Vec<DatedReleaseTag>,
        #[serde(rename = "currentVersion")]
        current_version: String,
        #[serde(rename = "minReleaseAgeMs")]
        min_release_age_ms: i64,
        now: i64,
    },
    IsReleaseOldEnough {
        entry: DatedReleaseTag,
        cutoff: i64,
    },
    ClassifyFailure {
        message: String,
    },
    ParseManifest {
        #[serde(rename = "manifestText")]
        manifest_text: String,
    },
    ResolveExpectedSha512 {
        files: Vec<ManifestFileEntry>,
        #[serde(rename = "downloadedFile")]
        downloaded_file: String,
        #[serde(rename = "packageExtension")]
        package_extension: String,
    },
    VerifyFileSha512 {
        path: String,
        #[serde(rename = "expectedBase64")]
        expected_base64: String,
    },
    DecideUpdateCheckAction {
        #[serde(rename = "updatesEnabled")]
        updates_enabled: bool,
        #[serde(rename = "isPackaged")]
        is_packaged: bool,
        #[serde(rename = "hasLocalBuild")]
        has_local_build: bool,
        #[serde(rename = "hasPinnedBuild")]
        has_pinned_build: bool,
    },
}

#[derive(Debug, Serialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct UpdaterPolicyResponse {
    pub ok: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub comparison: Option<i32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub valid: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub prerelease: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub channel: Option<ReleaseChannel>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub manifest_name: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub supported: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub dedicated_repo: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub repo: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub requires_manual_install: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub policy: Option<TeamUpdatePolicy>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub minimum_version: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub allowed: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub selection: Option<ReleaseSelectionDecision>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub release_delay: Option<ApplyReleaseDelayResult>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub old_enough: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub missing_manifest: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub release_transition: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub assets_publishing: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub benign: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub manifest: Option<ParsedUpdateManifest>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub expected_sha512: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub verified: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub action: Option<UpdateCheckAction>,
}

pub fn handle_updater_policy_request(req: UpdaterPolicyRequest) -> UpdaterPolicyResponse {
    match req {
        UpdaterPolicyRequest::CompareVersions { left, right } => UpdaterPolicyResponse {
            ok: true,
            comparison: Some(compare_versions(&left, &right)),
            ..Default::default()
        },
        UpdaterPolicyRequest::IsValidVersion { version } => UpdaterPolicyResponse {
            ok: true,
            valid: Some(is_valid_version(&version)),
            ..Default::default()
        },
        UpdaterPolicyRequest::IsPrereleaseVersion { version } => UpdaterPolicyResponse {
            ok: true,
            prerelease: Some(is_prerelease_version(&version)),
            ..Default::default()
        },
        UpdaterPolicyRequest::GetVersionChannel { version } => UpdaterPolicyResponse {
            ok: true,
            channel: get_version_channel(&version),
            ..Default::default()
        },
        UpdaterPolicyRequest::IsPerfPrereleaseTag { tag } => UpdaterPolicyResponse {
            ok: true,
            valid: Some(is_perf_prerelease_tag(&tag)),
            ..Default::default()
        },
        UpdaterPolicyRequest::GetPlatformManifestName { platform, arch } => UpdaterPolicyResponse {
            ok: true,
            manifest_name: Some(get_platform_manifest_name(&platform, &arch)),
            ..Default::default()
        },
        UpdaterPolicyRequest::ChannelSupport {
            channel,
            platform,
            running_channel,
        } => UpdaterPolicyResponse {
            ok: true,
            supported: Some(is_channel_supported_on_platform(channel, &platform)),
            dedicated_repo: Some(has_dedicated_release_repo(channel)),
            repo: Some(get_release_repo_for_channel(channel).to_string()),
            requires_manual_install: Some(requires_manual_dev_channel_install(
                &platform,
                running_channel,
                channel,
            )),
            ..Default::default()
        },
        UpdaterPolicyRequest::ApplyEmergencyFloor {
            team,
            minimum,
            current_version,
        } => UpdaterPolicyResponse {
            ok: true,
            policy: apply_emergency_update_floor(team, minimum.as_deref(), &current_version),
            ..Default::default()
        },
        UpdaterPolicyRequest::RequiredMinimumVersion {
            policy,
            current_version,
        } => UpdaterPolicyResponse {
            ok: true,
            minimum_version: required_minimum_version(policy.as_ref(), &current_version),
            ..Default::default()
        },
        UpdaterPolicyRequest::RequiresTeamRelease {
            policy,
            current_version,
            version,
        } => UpdaterPolicyResponse {
            ok: true,
            allowed: Some(requires_team_release(
                policy.as_ref(),
                &current_version,
                &version,
            )),
            ..Default::default()
        },
        UpdaterPolicyRequest::TeamAllowsUpdate {
            policy,
            approval,
            version,
            routine_release,
        } => UpdaterPolicyResponse {
            ok: true,
            allowed: Some(team_allows_update(
                policy.as_ref(),
                approval.as_ref(),
                &version,
                routine_release,
            )),
            ..Default::default()
        },
        UpdaterPolicyRequest::ReleaseSelectionPolicy {
            team,
            variant,
            version,
            include_prerelease,
            member_channel,
            ignore_delay,
            member_delay_days,
        } => UpdaterPolicyResponse {
            ok: true,
            selection: Some(release_selection_policy(
                team.as_ref(),
                variant,
                &version,
                include_prerelease,
                member_channel,
                ignore_delay,
                member_delay_days,
            )),
            ..Default::default()
        },
        UpdaterPolicyRequest::ApplyReleaseDelay {
            candidates,
            all_tags,
            current_version,
            min_release_age_ms,
            now,
        } => UpdaterPolicyResponse {
            ok: true,
            release_delay: Some(apply_release_delay(
                &candidates,
                &all_tags,
                &current_version,
                min_release_age_ms,
                now,
            )),
            ..Default::default()
        },
        UpdaterPolicyRequest::IsReleaseOldEnough { entry, cutoff } => UpdaterPolicyResponse {
            ok: true,
            old_enough: Some(is_release_old_enough(&entry, cutoff)),
            ..Default::default()
        },
        UpdaterPolicyRequest::ClassifyFailure { message } => {
            let normalized = message.to_lowercase();
            UpdaterPolicyResponse {
                ok: true,
                missing_manifest: Some(is_missing_update_manifest_failure(&message)),
                release_transition: Some(is_github_release_transition_failure(&normalized)),
                assets_publishing: Some(is_release_assets_publishing_failure(&message)),
                benign: Some(is_benign_check_failure(&message)),
                ..Default::default()
            }
        }
        UpdaterPolicyRequest::ParseManifest { manifest_text } => {
            match parse_update_manifest(&manifest_text) {
                Ok(manifest) => UpdaterPolicyResponse {
                    ok: true,
                    manifest: Some(manifest),
                    ..Default::default()
                },
                Err(err) => UpdaterPolicyResponse {
                    ok: false,
                    error: Some(err),
                    ..Default::default()
                },
            }
        }
        UpdaterPolicyRequest::ResolveExpectedSha512 {
            files,
            downloaded_file,
            package_extension,
        } => UpdaterPolicyResponse {
            ok: true,
            expected_sha512: resolve_expected_sha512(&files, &downloaded_file, &package_extension),
            ..Default::default()
        },
        UpdaterPolicyRequest::VerifyFileSha512 {
            path,
            expected_base64,
        } => match verify_file_sha512_base64(std::path::Path::new(&path), &expected_base64) {
            Ok(verified) => UpdaterPolicyResponse {
                ok: true,
                verified: Some(verified),
                ..Default::default()
            },
            Err(err) => UpdaterPolicyResponse {
                ok: false,
                error: Some(err),
                ..Default::default()
            },
        },
        UpdaterPolicyRequest::DecideUpdateCheckAction {
            updates_enabled,
            is_packaged,
            has_local_build,
            has_pinned_build,
        } => UpdaterPolicyResponse {
            ok: true,
            action: Some(decide_update_check_action(
                updates_enabled,
                is_packaged,
                has_local_build,
                has_pinned_build,
            )),
            ..Default::default()
        },
    }
}

pub fn serve_updater_policy<R: BufRead, W: Write>(
    mut reader: R,
    mut writer: W,
) -> std::io::Result<()> {
    let mut line = String::new();
    loop {
        line.clear();
        let n = reader.read_line(&mut line)?;
        if n == 0 {
            break;
        }
        let trimmed = line.trim();
        if trimmed.is_empty() {
            continue;
        }
        let response = match serde_json::from_str::<UpdaterPolicyRequest>(trimmed) {
            Ok(req) => handle_updater_policy_request(req),
            Err(err) => UpdaterPolicyResponse {
                ok: false,
                error: Some(format!("Invalid updater policy request: {err}")),
                ..Default::default()
            },
        };
        serde_json::to_writer(&mut writer, &response)?;
        writer.write_all(b"\n")?;
        writer.flush()?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn resolves_the_digest_for_a_windows_download_path() {
        let digest = format!("{}==", "A".repeat(86));
        let files: Vec<ManifestFileEntry> = serde_json::from_value(serde_json::json!([
            { "url": "Tavro-windows-setup.exe", "sha512": digest }
        ]))
        .expect("manifest entry");
        for path in [r"C:\Users\me\pending\Tavro-windows-setup.exe", "/tmp/Tavro-windows-setup.exe"] {
            assert_eq!(resolve_expected_sha512(&files, path, "exe"), Some(digest.clone()), "{path}");
        }
        assert_eq!(resolve_expected_sha512(&files, r"C:\Users\me\other.exe", "exe"), None);
    }

    #[test]
    fn parses_manifest_and_verifies_sha512() {
        let payload = b"tavro-installer-bytes";
        let digest = encode_base64(&Sha512::digest(payload));
        assert!(is_valid_sha512_base64(&digest));
        assert!(!is_valid_sha512_base64("not-a-digest!"));

        let yaml = format!(
            "version: 1.4.273\nfiles:\n  - url: Tavro%20Setup%201.4.273.deb\n    sha512: {digest}\npath: Tavro-1.4.273.deb\n"
        );
        let parsed = parse_update_manifest(&yaml).expect("valid yaml");
        assert_eq!(parsed.version.as_deref(), Some("1.4.273"));
        assert_eq!(
            parsed.asset_names,
            vec!["Tavro%20Setup%201.4.273.deb", "Tavro-1.4.273.deb"]
        );

        let expected = resolve_expected_sha512(
            &parsed.files,
            "/tmp/Tavro Setup 1.4.273.deb",
            "deb",
        );
        assert_eq!(expected.as_deref(), Some(digest.as_str()));

        let mut tmp = tempfile::NamedTempFile::new().expect("temp file");
        std::io::Write::write_all(&mut tmp, payload).expect("write payload");
        assert!(verify_file_sha512_base64(tmp.path(), &digest).expect("verify"));
    }

    #[test]
    fn rejects_conflicting_sha512_digests() {
        let digest1 = encode_base64(&Sha512::digest(b"a"));
        let digest2 = encode_base64(&Sha512::digest(b"b"));
        let files = vec![
            ManifestFileEntry {
                url: Some("tavro.deb".to_string()),
                path: None,
                sha512: Some(digest1),
                size: None,
            },
            ManifestFileEntry {
                url: Some("https://mirror.example.com/tavro.deb".to_string()),
                path: None,
                sha512: Some(digest2),
                size: None,
            },
        ];
        assert_eq!(resolve_expected_sha512(&files, "/tmp/tavro.deb", "deb"), None);
    }
}
