use crate::updater_manifest::{
    ManifestFileEntry, decode_base64_strict, encode_base64, extract_url_pathname,
    is_valid_sha512_base64, parse_update_manifest, resolve_expected_sha512,
};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha512};
use std::fs::File;
use std::io::{self, BufRead, Read, Write};
use std::path::{Component, Path, PathBuf};

pub const MAX_UPDATER_VERIFY_MANIFEST_BYTES: usize = 256 * 1024;
pub const MAX_UPDATER_VERIFY_FILES: usize = 512;
pub const MAX_UPDATER_VERIFY_PATH_BYTES: usize = 4096;
pub const MAX_UPDATER_VERIFY_WARNINGS: usize = 8;
pub const DEFAULT_MAX_DOWNLOAD_VERIFY_BYTES: u64 = 2 * 1024 * 1024 * 1024;
pub const MAX_DOWNLOAD_VERIFY_BYTES_LIMIT: u64 = 8 * 1024 * 1024 * 1024;
const HASH_CHUNK_BYTES: usize = 64 * 1024;
const SHA512_BYTE_LENGTH: usize = 64;
const MAX_UPDATER_VERIFY_REQUEST_LINE_BYTES: usize = 1024 * 1024;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum ArtifactVerifyFailureKind {
    InvalidRequest,
    RequestTooLarge,
    InvalidPath,
    PathTraversal,
    OutsideCacheRoot,
    PendingCacheShape,
    SymlinkEscape,
    Missing,
    NotRegular,
    TooLarge,
    SizeMismatch,
    DigestMissing,
    DigestInvalid,
    DigestMismatch,
    DigestConflict,
    ManifestParseFailed,
    ManifestVersionMismatch,
    ManifestFileMissing,
    ReadFailed,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum ArtifactRecoveryAction {
    None,
    Redownload,
    DiscardArtifact,
    Retry,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum LinuxPackageUnavailableReason {
    Missing,
    NotRegular,
    HashMismatch,
    ReadFailed,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum InstallPreflightPlatform {
    Darwin,
    Win32,
    Linux,
    Unsupported,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum WindowsInstallDirectoryStatus {
    Dedicated,
    NotDedicated,
    ContainsWhitespace,
    Missing,
    NotApplicable,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum InstallPreflightDecision {
    Proceed,
    Wait,
    Block,
    ManualInstall,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum InstallPreflightReason {
    Ok,
    UnsupportedPlatform,
    InvalidInstallPath,
    ArtifactNotVerified,
    ArtifactCorrupt,
    AppTranslocated,
    InstallPathNotWritable,
    ReadOnlyVolume,
    InsufficientPermissions,
    RunningInstances,
    InstallerNotReady,
    ManualInstallRequired,
    PackageMarkerUnusable,
    ExternallyManaged,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum InstallRecoveryAction {
    None,
    Redownload,
    DiscardArtifact,
    MoveAppToApplications,
    GrantPermissions,
    ChooseWritableVolume,
    WaitForStaging,
    CloseRunningInstances,
    RelaunchElevated,
    UsePackageManager,
    RepairInstall,
    UseDefaultInstallDirectory,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct InstallPreflightInput {
    pub platform: String,
    pub install_path: String,
    #[serde(default)]
    pub path_writable: bool,
    #[serde(default)]
    pub read_only_volume: bool,
    #[serde(default)]
    pub app_translocated: bool,
    #[serde(default)]
    pub blocking_instance_count: u32,
    #[serde(default)]
    pub installer_ready: Option<bool>,
    #[serde(default)]
    pub requires_elevation: bool,
    #[serde(default)]
    pub has_elevation: bool,
    #[serde(default)]
    pub artifact_verified: Option<bool>,
    #[serde(default)]
    pub artifact_failure_kind: Option<String>,
    #[serde(default)]
    pub package_type: Option<String>,
    #[serde(default)]
    pub externally_managed: bool,
    #[serde(default)]
    pub install_directory_status: Option<WindowsInstallDirectoryStatus>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct InstallPreflightResult {
    pub decision: InstallPreflightDecision,
    pub reason: InstallPreflightReason,
    pub recovery_action: InstallRecoveryAction,
    pub allowed: bool,
    pub requires_manual_install: bool,
    pub warnings: Vec<String>,
}

#[derive(Debug, Deserialize)]
#[serde(tag = "op", rename_all = "snake_case")]
pub enum UpdaterVerifyRequest {
    VerifyDownloadedArtifact {
        #[serde(rename = "downloadedFile")]
        downloaded_file: String,
        #[serde(default)]
        version: Option<String>,
        #[serde(rename = "packageExtension", default)]
        package_extension: Option<String>,
        #[serde(rename = "manifestText", default)]
        manifest_text: Option<String>,
        #[serde(default)]
        files: Vec<ManifestFileEntry>,
        #[serde(rename = "expectedSha512", default)]
        expected_sha512: Option<String>,
        #[serde(rename = "cacheRoot", default)]
        cache_root: Option<String>,
        #[serde(rename = "requirePendingCache", default)]
        require_pending_cache: bool,
        #[serde(rename = "maxFileSizeBytes", default)]
        max_file_size_bytes: Option<u64>,
    },
    ValidatePackageArtifact {
        path: String,
        #[serde(rename = "expectedSha512")]
        expected_sha512: String,
        #[serde(rename = "cacheRoot")]
        cache_root: String,
        #[serde(rename = "maxFileSizeBytes", default)]
        max_file_size_bytes: Option<u64>,
    },
    IsInUpdaterPendingCache {
        #[serde(rename = "cacheRoot")]
        cache_root: String,
        #[serde(rename = "filePath")]
        file_path: String,
    },
    EvaluateInstallPreflight {
        input: InstallPreflightInput,
    },
}

#[derive(Debug, Serialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct UpdaterVerifyResponse {
    pub ok: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub verified: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub failure_kind: Option<ArtifactVerifyFailureKind>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub recovery_action: Option<ArtifactRecoveryAction>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub expected_sha512: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub actual_sha512: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub file_size: Option<u64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub manifest_version: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub in_pending_cache: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub package_unavailable_reason: Option<LinuxPackageUnavailableReason>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub preflight: Option<InstallPreflightResult>,
}

type VerifyFailure = (ArtifactVerifyFailureKind, String);

struct DownloadVerifyInput<'a> {
    downloaded_file: &'a str,
    version: Option<&'a str>,
    package_extension: Option<&'a str>,
    manifest_text: Option<&'a str>,
    files: &'a [ManifestFileEntry],
    expected_sha512: Option<&'a str>,
    cache_root: Option<&'a str>,
    require_pending_cache: bool,
    max_file_size_bytes: Option<u64>,
}

struct ExpectedArtifact {
    digest_base64: String,
    digest_bytes: Vec<u8>,
    expected_size: Option<u64>,
    manifest_version: Option<String>,
}

fn fail_verify<T>(
    kind: ArtifactVerifyFailureKind,
    detail: impl Into<String>,
) -> Result<T, VerifyFailure> {
    Err((kind, detail.into()))
}

fn map_io_failure(error: io::Error) -> VerifyFailure {
    match error.kind() {
        io::ErrorKind::NotFound => (ArtifactVerifyFailureKind::Missing, error.to_string()),
        _ => (ArtifactVerifyFailureKind::ReadFailed, error.to_string()),
    }
}

fn recovery_action_for(kind: ArtifactVerifyFailureKind) -> ArtifactRecoveryAction {
    match kind {
        ArtifactVerifyFailureKind::PathTraversal
        | ArtifactVerifyFailureKind::OutsideCacheRoot
        | ArtifactVerifyFailureKind::PendingCacheShape
        | ArtifactVerifyFailureKind::SymlinkEscape
        | ArtifactVerifyFailureKind::NotRegular => ArtifactRecoveryAction::DiscardArtifact,
        ArtifactVerifyFailureKind::ReadFailed => ArtifactRecoveryAction::Retry,
        ArtifactVerifyFailureKind::InvalidRequest
        | ArtifactVerifyFailureKind::RequestTooLarge
        | ArtifactVerifyFailureKind::InvalidPath => ArtifactRecoveryAction::None,
        _ => ArtifactRecoveryAction::Redownload,
    }
}

fn validate_absolute_path(path: &str, label: &str) -> Result<PathBuf, VerifyFailure> {
    if path.is_empty() || path.len() > MAX_UPDATER_VERIFY_PATH_BYTES || path.contains('\0') {
        return fail_verify(
            ArtifactVerifyFailureKind::InvalidPath,
            format!("{label} is empty, too long, or contains NUL"),
        );
    }
    let parsed = PathBuf::from(path);
    if !parsed.is_absolute() {
        return fail_verify(
            ArtifactVerifyFailureKind::InvalidPath,
            format!("{label} is not absolute: {path}"),
        );
    }
    if parsed
        .components()
        .any(|component| matches!(component, Component::ParentDir))
    {
        return fail_verify(
            ArtifactVerifyFailureKind::PathTraversal,
            format!("{label} contains a parent-directory traversal: {path}"),
        );
    }
    Ok(parsed)
}

fn normalize_extension(package_extension: Option<&str>, downloaded_file: &str) -> Option<String> {
    if let Some(extension) = package_extension
        .map(str::trim)
        .filter(|value| !value.is_empty())
    {
        let normalized = extension.trim_start_matches('.').to_lowercase();
        if !normalized.is_empty() {
            return Some(normalized);
        }
    }
    Path::new(downloaded_file)
        .extension()
        .and_then(|value| value.to_str())
        .map(str::to_lowercase)
        .filter(|value| !value.is_empty())
}

fn find_matching_file_size(
    files: &[ManifestFileEntry],
    target_name: &str,
    extension: &str,
    digest: &str,
) -> Option<u64> {
    let suffix = format!(".{extension}");
    let mut resolved_size: Option<u64> = None;
    for entry in files {
        let Some(url) = entry.url.as_deref().filter(|value| !value.is_empty()) else {
            continue;
        };
        let Some(pathname) = extract_url_pathname(url) else {
            continue;
        };
        if !pathname.to_lowercase().ends_with(&suffix) {
            continue;
        }
        let basename = pathname.rsplit('/').next().unwrap_or(&pathname);
        if basename != target_name || entry.sha512.as_deref() != Some(digest) {
            continue;
        }
        if let Some(size) = entry.size {
            match resolved_size {
                Some(previous) if previous != size => return None,
                Some(_) => {}
                None => resolved_size = Some(size),
            }
        }
    }
    resolved_size
}

fn resolve_expected_artifact(
    downloaded_file: &str,
    version: Option<&str>,
    package_extension: Option<&str>,
    manifest_text: Option<&str>,
    files: &[ManifestFileEntry],
    expected_sha512: Option<&str>,
) -> Result<ExpectedArtifact, VerifyFailure> {
    if files.len() > MAX_UPDATER_VERIFY_FILES {
        return fail_verify(
            ArtifactVerifyFailureKind::RequestTooLarge,
            format!("too many manifest files (limit {MAX_UPDATER_VERIFY_FILES})"),
        );
    }
    if let Some(text) = manifest_text
        && text.len() > MAX_UPDATER_VERIFY_MANIFEST_BYTES
    {
        return fail_verify(
            ArtifactVerifyFailureKind::RequestTooLarge,
            format!("manifest exceeds {MAX_UPDATER_VERIFY_MANIFEST_BYTES} bytes"),
        );
    }
    let Some(target_name) = Path::new(downloaded_file)
        .file_name()
        .and_then(|value| value.to_str())
    else {
        return fail_verify(
            ArtifactVerifyFailureKind::InvalidPath,
            "downloaded file path has no file name",
        );
    };
    let extension = normalize_extension(package_extension, downloaded_file);
    let mut manifest_version: Option<String> = None;
    let mut resolved_digest: Option<String> = None;
    let mut resolved_size: Option<u64> = None;

    if let Some(text) = manifest_text {
        if text.trim().is_empty() {
            return fail_verify(
                ArtifactVerifyFailureKind::ManifestParseFailed,
                "update manifest is empty",
            );
        }
        let parsed = parse_update_manifest(text)
            .map_err(|error| (ArtifactVerifyFailureKind::ManifestParseFailed, error))?;
        manifest_version = parsed.version.clone();
        let expected_version = version.map(str::trim).filter(|value| !value.is_empty());
        let parsed_version = parsed
            .version
            .as_deref()
            .map(str::trim)
            .filter(|value| !value.is_empty());
        if let (Some(expected), Some(actual)) = (expected_version, parsed_version)
            && expected != actual
        {
            return fail_verify(
                ArtifactVerifyFailureKind::ManifestVersionMismatch,
                format!("manifest version {actual} does not match expected version {expected}"),
            );
        }
        if let Some(extension) = extension.as_deref()
            && let Some(digest) = resolve_expected_sha512(&parsed.files, downloaded_file, extension)
        {
            resolved_size = find_matching_file_size(&parsed.files, target_name, extension, &digest);
            resolved_digest = Some(digest);
        }
        if resolved_digest.is_none()
            && let (Some(path), Some(sha512)) = (parsed.path.as_deref(), parsed.sha512.as_deref())
        {
            let path_name = Path::new(path).file_name().and_then(|value| value.to_str());
            let sha512 = sha512.trim();
            if path_name == Some(target_name) {
                if !is_valid_sha512_base64(sha512) {
                    return fail_verify(
                        ArtifactVerifyFailureKind::DigestInvalid,
                        "manifest path digest is not valid base64 for 64 bytes",
                    );
                }
                resolved_digest = Some(sha512.to_string());
            }
        }
        if resolved_digest.is_none() && !parsed.files.is_empty() {
            return fail_verify(
                ArtifactVerifyFailureKind::ManifestFileMissing,
                format!("update manifest does not contain a verified entry for {target_name}"),
            );
        }
    }

    if !files.is_empty()
        && let Some(extension) = extension.as_deref()
        && let Some(digest) = resolve_expected_sha512(files, downloaded_file, extension)
    {
        if let Some(existing) = &resolved_digest {
            if existing != &digest {
                return fail_verify(
                    ArtifactVerifyFailureKind::DigestConflict,
                    "manifest and file list provide different SHA-512 digests",
                );
            }
        } else {
            resolved_digest = Some(digest);
        }
        if resolved_size.is_none() {
            resolved_size = find_matching_file_size(
                files,
                target_name,
                extension,
                resolved_digest.as_deref().unwrap_or_default(),
            );
        }
    }

    if let Some(expected) = expected_sha512
        .map(str::trim)
        .filter(|value| !value.is_empty())
    {
        if !is_valid_sha512_base64(expected) {
            return fail_verify(
                ArtifactVerifyFailureKind::DigestInvalid,
                "expected SHA-512 digest is not valid base64 for 64 bytes",
            );
        }
        if let Some(existing) = &resolved_digest
            && existing != expected
        {
            return fail_verify(
                ArtifactVerifyFailureKind::DigestConflict,
                "explicit SHA-512 digest does not match the manifest digest",
            );
        }
        resolved_digest = Some(expected.to_string());
    }

    let Some(digest_base64) = resolved_digest else {
        return fail_verify(
            ArtifactVerifyFailureKind::DigestMissing,
            "no expected SHA-512 digest was found in the update manifest or request",
        );
    };
    let Some(digest_bytes) = decode_base64_strict(&digest_base64) else {
        return fail_verify(
            ArtifactVerifyFailureKind::DigestInvalid,
            "expected SHA-512 digest could not be decoded",
        );
    };
    if digest_bytes.len() != SHA512_BYTE_LENGTH {
        return fail_verify(
            ArtifactVerifyFailureKind::DigestInvalid,
            format!(
                "expected SHA-512 digest decodes to {} bytes",
                digest_bytes.len()
            ),
        );
    }
    if let Some(extension) = extension.as_deref() {
        let suffix = format!(".{extension}");
        if !target_name.to_lowercase().ends_with(&suffix) {
            return fail_verify(
                ArtifactVerifyFailureKind::ManifestFileMissing,
                format!("downloaded file {target_name} does not match extension .{extension}"),
            );
        }
    }
    Ok(ExpectedArtifact {
        digest_base64,
        digest_bytes,
        expected_size: resolved_size,
        manifest_version,
    })
}

fn check_cache_containment(
    file_path: &Path,
    cache_root: &str,
    require_pending_cache: bool,
) -> Result<(), VerifyFailure> {
    let root_path = validate_absolute_path(cache_root, "cache root")?;
    if file_path == root_path || !file_path.starts_with(&root_path) {
        return fail_verify(
            ArtifactVerifyFailureKind::OutsideCacheRoot,
            "downloaded file is outside the updater cache root",
        );
    }
    let Some(file_name) = file_path.file_name() else {
        return fail_verify(
            ArtifactVerifyFailureKind::InvalidPath,
            "downloaded file path has no file name",
        );
    };
    let Some(parent) = file_path.parent() else {
        return fail_verify(
            ArtifactVerifyFailureKind::InvalidPath,
            "downloaded file path has no parent directory",
        );
    };
    let real_root = std::fs::canonicalize(&root_path).map_err(map_io_failure)?;
    let real_parent = std::fs::canonicalize(parent).map_err(map_io_failure)?;
    let real_file = real_parent.join(file_name);
    if real_file == real_root || !real_file.starts_with(&real_root) {
        return fail_verify(
            ArtifactVerifyFailureKind::SymlinkEscape,
            "downloaded file resolves outside the updater cache root",
        );
    }
    if require_pending_cache {
        let pending_shape = real_parent
            .file_name()
            .and_then(|value| value.to_str())
            .is_some_and(|name| name == "pending")
            && real_parent
                .parent()
                .and_then(Path::parent)
                .is_some_and(|grandparent| grandparent == real_root.as_path());
        if !pending_shape {
            return fail_verify(
                ArtifactVerifyFailureKind::PendingCacheShape,
                "downloaded file is not directly inside <cache>/<updater>/pending",
            );
        }
    }
    Ok(())
}

fn constant_time_eq(left: &[u8], right: &[u8]) -> bool {
    if left.len() != right.len() {
        return false;
    }
    let mut difference = 0u8;
    for (left_byte, right_byte) in left.iter().zip(right) {
        difference |= left_byte ^ right_byte;
    }
    difference == 0
}

fn verification_failure(
    mut response: UpdaterVerifyResponse,
    kind: ArtifactVerifyFailureKind,
    detail: String,
) -> UpdaterVerifyResponse {
    response.ok = true;
    response.verified = Some(false);
    response.failure_kind = Some(kind);
    response.recovery_action = Some(recovery_action_for(kind));
    response.error = Some(detail);
    response
}

fn verify_downloaded_artifact_impl(input: &DownloadVerifyInput<'_>) -> UpdaterVerifyResponse {
    let mut response = UpdaterVerifyResponse {
        ok: true,
        ..Default::default()
    };
    let file_path = match validate_absolute_path(input.downloaded_file, "downloaded file") {
        Ok(path) => path,
        Err((kind, detail)) => return verification_failure(response, kind, detail),
    };
    let expected = match resolve_expected_artifact(
        input.downloaded_file,
        input.version,
        input.package_extension,
        input.manifest_text,
        input.files,
        input.expected_sha512,
    ) {
        Ok(expected) => expected,
        Err((kind, detail)) => return verification_failure(response, kind, detail),
    };
    response.expected_sha512 = Some(expected.digest_base64.clone());
    response.manifest_version = expected.manifest_version.clone();

    if let Some(cache_root) = input.cache_root.filter(|value| !value.is_empty())
        && let Err((kind, detail)) =
            check_cache_containment(&file_path, cache_root, input.require_pending_cache)
    {
        return verification_failure(response, kind, detail);
    }

    let metadata = match std::fs::symlink_metadata(&file_path) {
        Ok(metadata) => metadata,
        Err(error) => {
            let (kind, detail) = map_io_failure(error);
            return verification_failure(response, kind, detail);
        }
    };
    if metadata.file_type().is_symlink() {
        return verification_failure(
            response,
            ArtifactVerifyFailureKind::SymlinkEscape,
            "downloaded artifact must not be a symbolic link".to_string(),
        );
    }
    if !metadata.file_type().is_file() {
        return verification_failure(
            response,
            ArtifactVerifyFailureKind::NotRegular,
            "downloaded artifact is not a regular file".to_string(),
        );
    }
    let initial_size = metadata.len();
    response.file_size = Some(initial_size);
    let max_bytes = input
        .max_file_size_bytes
        .unwrap_or(DEFAULT_MAX_DOWNLOAD_VERIFY_BYTES)
        .min(MAX_DOWNLOAD_VERIFY_BYTES_LIMIT);
    if initial_size > max_bytes {
        return verification_failure(
            response,
            ArtifactVerifyFailureKind::TooLarge,
            format!("downloaded artifact is {initial_size} bytes (limit {max_bytes})"),
        );
    }
    if let Some(expected_size) = expected.expected_size
        && expected_size != initial_size
    {
        return verification_failure(
            response,
            ArtifactVerifyFailureKind::SizeMismatch,
            format!(
                "downloaded artifact is {initial_size} bytes but manifest expects {expected_size}"
            ),
        );
    }

    let mut file = match File::open(&file_path) {
        Ok(file) => file,
        Err(error) => {
            let (kind, detail) = map_io_failure(error);
            return verification_failure(response, kind, detail);
        }
    };
    let mut hasher = Sha512::new();
    let mut buffer = vec![0u8; HASH_CHUNK_BYTES];
    let mut total_read: u64 = 0;
    loop {
        let bytes_read = match file.read(&mut buffer) {
            Ok(0) => break,
            Ok(count) => count,
            Err(error) => {
                let (kind, detail) = map_io_failure(error);
                return verification_failure(response, kind, detail);
            }
        };
        total_read = total_read.saturating_add(bytes_read as u64);
        if total_read > max_bytes {
            return verification_failure(
                response,
                ArtifactVerifyFailureKind::TooLarge,
                format!("downloaded artifact exceeds limit of {max_bytes} bytes"),
            );
        }
        hasher.update(&buffer[..bytes_read]);
    }
    let actual_digest = hasher.finalize();
    response.file_size = Some(total_read);
    response.actual_sha512 = Some(encode_base64(actual_digest.as_slice()));
    if !constant_time_eq(actual_digest.as_slice(), &expected.digest_bytes) {
        return verification_failure(
            response,
            ArtifactVerifyFailureKind::DigestMismatch,
            "downloaded artifact SHA-512 does not match the expected digest".to_string(),
        );
    }
    response.verified = Some(true);
    response
}

fn map_package_unavailable_reason(
    kind: ArtifactVerifyFailureKind,
) -> LinuxPackageUnavailableReason {
    match kind {
        ArtifactVerifyFailureKind::Missing => LinuxPackageUnavailableReason::Missing,
        ArtifactVerifyFailureKind::ReadFailed => LinuxPackageUnavailableReason::ReadFailed,
        ArtifactVerifyFailureKind::DigestMismatch
        | ArtifactVerifyFailureKind::DigestInvalid
        | ArtifactVerifyFailureKind::DigestMissing
        | ArtifactVerifyFailureKind::DigestConflict => LinuxPackageUnavailableReason::HashMismatch,
        _ => LinuxPackageUnavailableReason::NotRegular,
    }
}

fn is_in_updater_pending_cache_impl(cache_root: &str, file_path: &str) -> bool {
    let Ok(parsed) = validate_absolute_path(file_path, "file path") else {
        return false;
    };
    check_cache_containment(&parsed, cache_root, true).is_ok()
}

fn normalize_platform(platform: &str) -> InstallPreflightPlatform {
    match platform.trim().to_ascii_lowercase().as_str() {
        "darwin" | "macos" | "mac" => InstallPreflightPlatform::Darwin,
        "win32" | "windows" => InstallPreflightPlatform::Win32,
        "linux" => InstallPreflightPlatform::Linux,
        _ => InstallPreflightPlatform::Unsupported,
    }
}

fn is_valid_install_path(platform: InstallPreflightPlatform, path: &str) -> bool {
    if path.is_empty() || path.len() > MAX_UPDATER_VERIFY_PATH_BYTES || path.contains('\0') {
        return false;
    }
    match platform {
        InstallPreflightPlatform::Darwin | InstallPreflightPlatform::Linux => {
            path.starts_with('/') && path.len() > 1
        }
        InstallPreflightPlatform::Win32 => {
            let bytes = path.as_bytes();
            if bytes.len() >= 4
                && bytes[0].is_ascii_alphabetic()
                && bytes[1] == b':'
                && (bytes[2] == b'\\' || bytes[2] == b'/')
            {
                return true;
            }
            path.starts_with("\\\\") && path.len() > 2
        }
        InstallPreflightPlatform::Unsupported => false,
    }
}

fn push_warning(warnings: &mut Vec<String>, warning: &str) {
    if warnings.len() < MAX_UPDATER_VERIFY_WARNINGS
        && !warnings.iter().any(|existing| existing == warning)
    {
        warnings.push(warning.to_string());
    }
}

fn preflight_result(
    decision: InstallPreflightDecision,
    reason: InstallPreflightReason,
    recovery_action: InstallRecoveryAction,
    warnings: Vec<String>,
) -> InstallPreflightResult {
    InstallPreflightResult {
        decision,
        reason,
        recovery_action,
        allowed: decision == InstallPreflightDecision::Proceed,
        requires_manual_install: decision == InstallPreflightDecision::ManualInstall,
        warnings,
    }
}

fn preflight_block(
    reason: InstallPreflightReason,
    recovery_action: InstallRecoveryAction,
) -> InstallPreflightResult {
    preflight_result(
        InstallPreflightDecision::Block,
        reason,
        recovery_action,
        Vec::new(),
    )
}

fn artifact_failure_kind_is_corrupt(kind: &str) -> bool {
    matches!(
        kind,
        "symlink-escape"
            | "outside-cache-root"
            | "pending-cache-shape"
            | "path-traversal"
            | "not-regular"
    )
}

fn evaluate_install_preflight_impl(input: &InstallPreflightInput) -> InstallPreflightResult {
    let platform = normalize_platform(&input.platform);
    if platform == InstallPreflightPlatform::Unsupported {
        return preflight_block(
            InstallPreflightReason::UnsupportedPlatform,
            InstallRecoveryAction::None,
        );
    }
    if !is_valid_install_path(platform, &input.install_path) {
        return preflight_block(
            InstallPreflightReason::InvalidInstallPath,
            InstallRecoveryAction::None,
        );
    }
    if input.artifact_verified == Some(false) || input.artifact_failure_kind.is_some() {
        let kind = input.artifact_failure_kind.as_deref().unwrap_or("unknown");
        return if artifact_failure_kind_is_corrupt(kind) {
            preflight_block(
                InstallPreflightReason::ArtifactCorrupt,
                InstallRecoveryAction::DiscardArtifact,
            )
        } else {
            preflight_block(
                InstallPreflightReason::ArtifactNotVerified,
                InstallRecoveryAction::Redownload,
            )
        };
    }
    match platform {
        InstallPreflightPlatform::Darwin => {
            let lower_path = input.install_path.to_ascii_lowercase();
            if input.app_translocated || lower_path.contains("/apptranslocation/") {
                return preflight_block(
                    InstallPreflightReason::AppTranslocated,
                    InstallRecoveryAction::MoveAppToApplications,
                );
            }
            if input.read_only_volume {
                return preflight_block(
                    InstallPreflightReason::ReadOnlyVolume,
                    InstallRecoveryAction::ChooseWritableVolume,
                );
            }
            if input.requires_elevation && !input.has_elevation {
                return preflight_block(
                    InstallPreflightReason::InsufficientPermissions,
                    InstallRecoveryAction::RelaunchElevated,
                );
            }
            if !input.path_writable {
                return preflight_block(
                    InstallPreflightReason::InstallPathNotWritable,
                    InstallRecoveryAction::GrantPermissions,
                );
            }
            if input.blocking_instance_count > 0 {
                return preflight_block(
                    InstallPreflightReason::RunningInstances,
                    InstallRecoveryAction::CloseRunningInstances,
                );
            }
            if input.installer_ready == Some(false) {
                return preflight_result(
                    InstallPreflightDecision::Wait,
                    InstallPreflightReason::InstallerNotReady,
                    InstallRecoveryAction::WaitForStaging,
                    Vec::new(),
                );
            }
            preflight_result(
                InstallPreflightDecision::Proceed,
                InstallPreflightReason::Ok,
                InstallRecoveryAction::None,
                Vec::new(),
            )
        }
        InstallPreflightPlatform::Win32 => {
            if input.read_only_volume {
                return preflight_block(
                    InstallPreflightReason::ReadOnlyVolume,
                    InstallRecoveryAction::ChooseWritableVolume,
                );
            }
            if input.requires_elevation && !input.has_elevation {
                return preflight_block(
                    InstallPreflightReason::InsufficientPermissions,
                    InstallRecoveryAction::RelaunchElevated,
                );
            }
            if !input.path_writable {
                return preflight_block(
                    InstallPreflightReason::InstallPathNotWritable,
                    InstallRecoveryAction::GrantPermissions,
                );
            }
            if input.blocking_instance_count > 0 {
                return preflight_block(
                    InstallPreflightReason::RunningInstances,
                    InstallRecoveryAction::CloseRunningInstances,
                );
            }
            let mut warnings = Vec::new();
            let mut recovery_action = InstallRecoveryAction::None;
            match input.install_directory_status {
                Some(WindowsInstallDirectoryStatus::Dedicated)
                | Some(WindowsInstallDirectoryStatus::NotApplicable)
                | None => {}
                Some(WindowsInstallDirectoryStatus::NotDedicated) => {
                    push_warning(&mut warnings, "install_directory_not_dedicated");
                    recovery_action = InstallRecoveryAction::UseDefaultInstallDirectory;
                }
                Some(WindowsInstallDirectoryStatus::ContainsWhitespace) => {
                    push_warning(&mut warnings, "install_directory_contains_whitespace");
                    recovery_action = InstallRecoveryAction::UseDefaultInstallDirectory;
                }
                Some(WindowsInstallDirectoryStatus::Missing) => {
                    push_warning(&mut warnings, "install_directory_missing");
                    recovery_action = InstallRecoveryAction::UseDefaultInstallDirectory;
                }
            }
            preflight_result(
                InstallPreflightDecision::Proceed,
                InstallPreflightReason::Ok,
                recovery_action,
                warnings,
            )
        }
        InstallPreflightPlatform::Linux => {
            let package_type = input
                .package_type
                .as_deref()
                .map(|value| value.trim().to_ascii_lowercase());
            match package_type.as_deref() {
                Some("deb") | Some("rpm") => {
                    return preflight_result(
                        InstallPreflightDecision::ManualInstall,
                        InstallPreflightReason::ManualInstallRequired,
                        InstallRecoveryAction::UsePackageManager,
                        Vec::new(),
                    );
                }
                Some("unusable") => {
                    return preflight_block(
                        InstallPreflightReason::PackageMarkerUnusable,
                        InstallRecoveryAction::RepairInstall,
                    );
                }
                Some("appimage") | Some("non-root") | Some("") | None => {}
                Some(_) => {
                    return preflight_block(
                        InstallPreflightReason::PackageMarkerUnusable,
                        InstallRecoveryAction::RepairInstall,
                    );
                }
            }
            if input.externally_managed {
                return preflight_block(
                    InstallPreflightReason::ExternallyManaged,
                    InstallRecoveryAction::UsePackageManager,
                );
            }
            if input.read_only_volume {
                return preflight_block(
                    InstallPreflightReason::ReadOnlyVolume,
                    InstallRecoveryAction::ChooseWritableVolume,
                );
            }
            if input.requires_elevation && !input.has_elevation {
                return preflight_block(
                    InstallPreflightReason::InsufficientPermissions,
                    InstallRecoveryAction::RelaunchElevated,
                );
            }
            if !input.path_writable {
                return preflight_block(
                    InstallPreflightReason::InstallPathNotWritable,
                    InstallRecoveryAction::GrantPermissions,
                );
            }
            if input.blocking_instance_count > 0 {
                return preflight_block(
                    InstallPreflightReason::RunningInstances,
                    InstallRecoveryAction::CloseRunningInstances,
                );
            }
            preflight_result(
                InstallPreflightDecision::Proceed,
                InstallPreflightReason::Ok,
                InstallRecoveryAction::None,
                Vec::new(),
            )
        }
        InstallPreflightPlatform::Unsupported => preflight_block(
            InstallPreflightReason::UnsupportedPlatform,
            InstallRecoveryAction::None,
        ),
    }
}

pub fn evaluate_install_preflight(input: &InstallPreflightInput) -> InstallPreflightResult {
    evaluate_install_preflight_impl(input)
}

pub fn handle_updater_verify_request(request: UpdaterVerifyRequest) -> UpdaterVerifyResponse {
    match request {
        UpdaterVerifyRequest::VerifyDownloadedArtifact {
            downloaded_file,
            version,
            package_extension,
            manifest_text,
            files,
            expected_sha512,
            cache_root,
            require_pending_cache,
            max_file_size_bytes,
        } => {
            let input = DownloadVerifyInput {
                downloaded_file: &downloaded_file,
                version: version.as_deref(),
                package_extension: package_extension.as_deref(),
                manifest_text: manifest_text.as_deref(),
                files: &files,
                expected_sha512: expected_sha512.as_deref(),
                cache_root: cache_root.as_deref(),
                require_pending_cache,
                max_file_size_bytes,
            };
            verify_downloaded_artifact_impl(&input)
        }
        UpdaterVerifyRequest::ValidatePackageArtifact {
            path,
            expected_sha512,
            cache_root,
            max_file_size_bytes,
        } => {
            let input = DownloadVerifyInput {
                downloaded_file: &path,
                version: None,
                package_extension: None,
                manifest_text: None,
                files: &[],
                expected_sha512: Some(&expected_sha512),
                cache_root: Some(&cache_root),
                require_pending_cache: true,
                max_file_size_bytes,
            };
            let mut response = verify_downloaded_artifact_impl(&input);
            if response.verified != Some(true) {
                let kind = response
                    .failure_kind
                    .unwrap_or(ArtifactVerifyFailureKind::InvalidRequest);
                response.package_unavailable_reason = Some(map_package_unavailable_reason(kind));
            }
            response
        }
        UpdaterVerifyRequest::IsInUpdaterPendingCache {
            cache_root,
            file_path,
        } => UpdaterVerifyResponse {
            ok: true,
            in_pending_cache: Some(is_in_updater_pending_cache_impl(&cache_root, &file_path)),
            ..Default::default()
        },
        UpdaterVerifyRequest::EvaluateInstallPreflight { input } => UpdaterVerifyResponse {
            ok: true,
            preflight: Some(evaluate_install_preflight_impl(&input)),
            ..Default::default()
        },
    }
}

enum BoundedRequestLine {
    Eof,
    Line(Vec<u8>),
    TooLong,
}

fn read_bounded_request_line<R: BufRead>(
    reader: &mut R,
    limit: usize,
) -> io::Result<BoundedRequestLine> {
    let mut bytes = Vec::new();
    let mut total = 0usize;
    let mut exceeded = false;
    loop {
        let available = reader.fill_buf()?;
        if available.is_empty() {
            return Ok(if total == 0 {
                BoundedRequestLine::Eof
            } else if exceeded {
                BoundedRequestLine::TooLong
            } else {
                BoundedRequestLine::Line(bytes)
            });
        }
        let (chunk_len, reached_newline) = match available.iter().position(|byte| *byte == b'\n') {
            Some(index) => (index + 1, true),
            None => (available.len(), false),
        };
        total = total.saturating_add(chunk_len);
        if total > limit {
            exceeded = true;
            bytes.clear();
        } else if !exceeded {
            bytes.extend_from_slice(&available[..chunk_len]);
        }
        reader.consume(chunk_len);
        if reached_newline {
            return Ok(if exceeded {
                BoundedRequestLine::TooLong
            } else {
                BoundedRequestLine::Line(bytes)
            });
        }
    }
}

fn invalid_request_response(error: String) -> UpdaterVerifyResponse {
    UpdaterVerifyResponse {
        ok: false,
        error: Some(format!("Invalid updater verify request: {error}")),
        ..Default::default()
    }
}

pub fn serve_updater_verify<R: BufRead, W: Write>(
    mut reader: R,
    mut writer: W,
) -> std::io::Result<()> {
    loop {
        let response =
            match read_bounded_request_line(&mut reader, MAX_UPDATER_VERIFY_REQUEST_LINE_BYTES)? {
                BoundedRequestLine::Eof => break,
                BoundedRequestLine::TooLong => invalid_request_response(format!(
                    "request line exceeds {MAX_UPDATER_VERIFY_REQUEST_LINE_BYTES} bytes"
                )),
                BoundedRequestLine::Line(bytes) => {
                    let text = match std::str::from_utf8(&bytes) {
                        Ok(text) => text,
                        Err(error) => {
                            let response = invalid_request_response(error.to_string());
                            serde_json::to_writer(&mut writer, &response)?;
                            writer.write_all(b"\n")?;
                            writer.flush()?;
                            continue;
                        }
                    };
                    let trimmed = text.trim();
                    if trimmed.is_empty() {
                        continue;
                    }
                    match serde_json::from_str::<UpdaterVerifyRequest>(trimmed) {
                        Ok(request) => handle_updater_verify_request(request),
                        Err(error) => invalid_request_response(error.to_string()),
                    }
                }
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

    fn sha512_base64(payload: &[u8]) -> String {
        encode_base64(Sha512::digest(payload).as_slice())
    }

    fn write_artifact(dir: &Path, name: &str, payload: &[u8]) -> PathBuf {
        let path = dir.join(name);
        std::fs::write(&path, payload).expect("write artifact");
        path
    }

    fn verify_request(path: &Path, payload: &[u8], extra: &str) -> UpdaterVerifyResponse {
        let digest = sha512_base64(payload);
        let manifest = format!(
            "version: 1.4.273\nfiles:\n  - url: {}\n    sha512: {digest}\n    size: {}\n",
            path.file_name().unwrap().to_string_lossy(),
            payload.len()
        );
        let request_json = format!(
            "{{\"op\":\"verify_downloaded_artifact\",\"downloadedFile\":{},\"version\":\"1.4.273\",\"manifestText\":{}{extra}}}",
            serde_json::to_string(&path.to_string_lossy()).unwrap(),
            serde_json::to_string(&manifest).unwrap()
        );
        let request: UpdaterVerifyRequest = serde_json::from_str(&request_json).expect("request");
        handle_updater_verify_request(request)
    }

    #[test]
    fn verifies_manifest_digest_and_size_then_rejects_tampering() {
        let temp = tempfile::tempdir().expect("tempdir");
        let payload = b"tavro-release-artifact-bytes";
        let path = write_artifact(temp.path(), "Tavro Setup 1.4.273.deb", payload);
        let response = verify_request(&path, payload, "");
        assert_eq!(response.verified, Some(true));
        assert_eq!(response.actual_sha512, Some(sha512_base64(payload)));
        assert_eq!(response.file_size, Some(payload.len() as u64));
        assert_eq!(response.manifest_version.as_deref(), Some("1.4.273"));

        let mut tampered = payload.to_vec();
        tampered[0] ^= 0xff;
        std::fs::write(&path, &tampered).expect("tamper");
        let response = verify_request(&path, payload, "");
        assert_eq!(response.verified, Some(false));
        assert_eq!(
            response.failure_kind,
            Some(ArtifactVerifyFailureKind::DigestMismatch)
        );
        assert_eq!(
            response.recovery_action,
            Some(ArtifactRecoveryAction::Redownload)
        );
    }

    #[test]
    fn rejects_manifest_version_mismatch_size_limit_and_missing_file() {
        let temp = tempfile::tempdir().expect("tempdir");
        let payload = b"tavro-payload";
        let path = write_artifact(temp.path(), "Tavro Setup 1.4.273.deb", payload);
        let digest = sha512_base64(payload);

        let explicit: UpdaterVerifyRequest = serde_json::from_value(serde_json::json!({
            "op": "verify_downloaded_artifact",
            "downloadedFile": path,
            "expectedSha512": digest,
        }))
        .expect("request");
        assert_eq!(handle_updater_verify_request(explicit).verified, Some(true));

        let manifest = format!(
            "version: 1.4.273\nfiles:\n  - url: Tavro%20Setup%201.4.273.deb\n    sha512: {digest}\n"
        );
        let request: UpdaterVerifyRequest = serde_json::from_value(serde_json::json!({
            "op": "verify_downloaded_artifact",
            "downloadedFile": path,
            "version": "1.4.999",
            "manifestText": manifest,
        }))
        .expect("request");
        let response = handle_updater_verify_request(request);
        assert_eq!(
            response.failure_kind,
            Some(ArtifactVerifyFailureKind::ManifestVersionMismatch)
        );

        let request: UpdaterVerifyRequest = serde_json::from_value(serde_json::json!({
            "op": "verify_downloaded_artifact",
            "downloadedFile": path,
            "version": "1.4.273",
            "manifestText": manifest,
            "maxFileSizeBytes": 4,
        }))
        .expect("request");
        let response = handle_updater_verify_request(request);
        assert_eq!(
            response.failure_kind,
            Some(ArtifactVerifyFailureKind::TooLarge)
        );

        std::fs::remove_file(&path).expect("remove");
        let request: UpdaterVerifyRequest = serde_json::from_value(serde_json::json!({
            "op": "verify_downloaded_artifact",
            "downloadedFile": path,
            "version": "1.4.273",
            "manifestText": manifest,
        }))
        .expect("request");
        let response = handle_updater_verify_request(request);
        assert_eq!(
            response.failure_kind,
            Some(ArtifactVerifyFailureKind::Missing)
        );
    }

    #[test]
    fn rejects_path_traversal_outside_cache_and_bad_digest() {
        let temp = tempfile::tempdir().expect("tempdir");
        let payload = b"payload";
        let path = write_artifact(temp.path(), "tavro.deb", payload);
        let digest = sha512_base64(payload);

        let traversal: UpdaterVerifyRequest = serde_json::from_value(serde_json::json!({
            "op": "verify_downloaded_artifact",
            "downloadedFile": format!("{}/../tavro.deb", temp.path().display()),
            "expectedSha512": digest,
        }))
        .expect("request");
        let response = handle_updater_verify_request(traversal);
        assert_eq!(
            response.failure_kind,
            Some(ArtifactVerifyFailureKind::PathTraversal)
        );

        let outside = tempfile::tempdir().expect("other");
        let request: UpdaterVerifyRequest = serde_json::from_value(serde_json::json!({
            "op": "verify_downloaded_artifact",
            "downloadedFile": path,
            "expectedSha512": digest,
            "cacheRoot": outside.path(),
            "requirePendingCache": true,
        }))
        .expect("request");
        let response = handle_updater_verify_request(request);
        assert_eq!(
            response.failure_kind,
            Some(ArtifactVerifyFailureKind::OutsideCacheRoot)
        );
        assert_eq!(
            response.recovery_action,
            Some(ArtifactRecoveryAction::DiscardArtifact)
        );

        let invalid_digest: UpdaterVerifyRequest = serde_json::from_value(serde_json::json!({
            "op": "verify_downloaded_artifact",
            "downloadedFile": path,
            "expectedSha512": "not-a-valid-base64-digest!",
        }))
        .expect("request");
        let response = handle_updater_verify_request(invalid_digest);
        assert_eq!(
            response.failure_kind,
            Some(ArtifactVerifyFailureKind::DigestInvalid)
        );
    }

    #[test]
    fn validates_pending_cache_layout_and_symlink_escape() {
        let temp = tempfile::tempdir().expect("tempdir");
        let cache_root = temp.path().join("cache");
        let pending = cache_root.join("tavro-updater").join("pending");
        std::fs::create_dir_all(&pending).expect("pending dir");
        let payload = b"linux-package-bytes";
        let digest = sha512_base64(payload);
        let package_path = write_artifact(&pending, "tavro.deb", payload);

        let request: UpdaterVerifyRequest = serde_json::from_value(serde_json::json!({
            "op": "validate_package_artifact",
            "path": package_path,
            "expectedSha512": digest,
            "cacheRoot": cache_root,
        }))
        .expect("request");
        let response = handle_updater_verify_request(request);
        assert_eq!(response.verified, Some(true));
        assert_eq!(response.package_unavailable_reason, None);

        let deep = cache_root.join("evil").join("nested").join("pending");
        std::fs::create_dir_all(&deep).expect("deep dir");
        let deep_path = write_artifact(&deep, "tavro.deb", payload);
        let request: UpdaterVerifyRequest = serde_json::from_value(serde_json::json!({
            "op": "validate_package_artifact",
            "path": deep_path,
            "expectedSha512": digest,
            "cacheRoot": cache_root,
        }))
        .expect("request");
        let response = handle_updater_verify_request(request);
        assert_eq!(
            response.package_unavailable_reason,
            Some(LinuxPackageUnavailableReason::NotRegular)
        );

        let request: UpdaterVerifyRequest = serde_json::from_value(serde_json::json!({
            "op": "is_in_updater_pending_cache",
            "cacheRoot": cache_root,
            "filePath": package_path,
        }))
        .expect("request");
        let response = handle_updater_verify_request(request);
        assert_eq!(response.in_pending_cache, Some(true));

        #[cfg(unix)]
        {
            let link_path = pending.join("link.deb");
            std::os::unix::fs::symlink(&package_path, &link_path).expect("symlink");
            let request: UpdaterVerifyRequest = serde_json::from_value(serde_json::json!({
                "op": "validate_package_artifact",
                "path": link_path,
                "expectedSha512": digest,
                "cacheRoot": cache_root,
            }))
            .expect("request");
            let response = handle_updater_verify_request(request);
            assert_eq!(
                response.package_unavailable_reason,
                Some(LinuxPackageUnavailableReason::NotRegular)
            );
        }
    }

    fn preflight_input(platform: &str) -> InstallPreflightInput {
        InstallPreflightInput {
            platform: platform.to_string(),
            install_path: if platform == "win32" {
                "C:\\Program Files\\Tavro\\Tavro.exe".to_string()
            } else if platform == "darwin" {
                "/Applications/Tavro.app/Contents/MacOS/Tavro".to_string()
            } else {
                "/opt/Tavro/tavro".to_string()
            },
            path_writable: true,
            read_only_volume: false,
            app_translocated: false,
            blocking_instance_count: 0,
            installer_ready: None,
            requires_elevation: false,
            has_elevation: true,
            artifact_verified: Some(true),
            artifact_failure_kind: None,
            package_type: None,
            externally_managed: false,
            install_directory_status: Some(WindowsInstallDirectoryStatus::Dedicated),
        }
    }

    #[test]
    fn evaluates_macos_preflight_boundaries() {
        let mut input = preflight_input("darwin");
        let ok = evaluate_install_preflight(&input);
        assert_eq!(ok.decision, InstallPreflightDecision::Proceed);
        assert!(ok.allowed);

        input.app_translocated = true;
        let blocked = evaluate_install_preflight(&input);
        assert_eq!(blocked.reason, InstallPreflightReason::AppTranslocated);
        assert_eq!(
            blocked.recovery_action,
            InstallRecoveryAction::MoveAppToApplications
        );
        input.app_translocated = false;
        input.install_path =
            "/Volumes/A/AppTranslocation/123/Tavro.app/Contents/MacOS/Tavro".to_string();
        assert_eq!(
            evaluate_install_preflight(&input).reason,
            InstallPreflightReason::AppTranslocated
        );
        input.install_path = "/Applications/Tavro.app/Contents/MacOS/Tavro".to_string();

        input.read_only_volume = true;
        assert_eq!(
            evaluate_install_preflight(&input).reason,
            InstallPreflightReason::ReadOnlyVolume
        );
        input.read_only_volume = false;

        input.path_writable = false;
        assert_eq!(
            evaluate_install_preflight(&input).reason,
            InstallPreflightReason::InstallPathNotWritable
        );
        input.path_writable = true;

        input.blocking_instance_count = 2;
        assert_eq!(
            evaluate_install_preflight(&input).reason,
            InstallPreflightReason::RunningInstances
        );
        input.blocking_instance_count = 0;

        input.installer_ready = Some(false);
        let waiting = evaluate_install_preflight(&input);
        assert_eq!(waiting.decision, InstallPreflightDecision::Wait);
        assert!(!waiting.allowed);
        assert_eq!(
            waiting.recovery_action,
            InstallRecoveryAction::WaitForStaging
        );
    }

    #[test]
    fn evaluates_windows_preflight_and_artifact_recovery() {
        let mut input = preflight_input("win32");
        let ok = evaluate_install_preflight(&input);
        assert_eq!(ok.decision, InstallPreflightDecision::Proceed);

        input.install_directory_status = Some(WindowsInstallDirectoryStatus::NotDedicated);
        let fallback = evaluate_install_preflight(&input);
        assert!(fallback.allowed);
        assert_eq!(
            fallback.recovery_action,
            InstallRecoveryAction::UseDefaultInstallDirectory
        );
        assert_eq!(fallback.warnings, vec!["install_directory_not_dedicated"]);

        input.install_directory_status = Some(WindowsInstallDirectoryStatus::ContainsWhitespace);
        let whitespace = evaluate_install_preflight(&input);
        assert!(whitespace.allowed);
        assert_eq!(
            whitespace.warnings,
            vec!["install_directory_contains_whitespace"]
        );

        input.install_directory_status = Some(WindowsInstallDirectoryStatus::Dedicated);
        input.requires_elevation = true;
        input.has_elevation = false;
        let elevation = evaluate_install_preflight(&input);
        assert_eq!(
            elevation.reason,
            InstallPreflightReason::InsufficientPermissions
        );
        assert_eq!(
            elevation.recovery_action,
            InstallRecoveryAction::RelaunchElevated
        );
        input.requires_elevation = false;
        input.has_elevation = true;

        input.artifact_verified = Some(false);
        input.artifact_failure_kind = Some("digest-mismatch".to_string());
        let corrupt = evaluate_install_preflight(&input);
        assert_eq!(corrupt.reason, InstallPreflightReason::ArtifactNotVerified);
        assert_eq!(corrupt.recovery_action, InstallRecoveryAction::Redownload);

        input.artifact_failure_kind = Some("symlink-escape".to_string());
        let escaped = evaluate_install_preflight(&input);
        assert_eq!(escaped.reason, InstallPreflightReason::ArtifactCorrupt);
        assert_eq!(
            escaped.recovery_action,
            InstallRecoveryAction::DiscardArtifact
        );
    }

    #[test]
    fn evaluates_linux_preflight_boundaries() {
        let mut input = preflight_input("linux");
        input.install_path = "/home/user/.local/bin/tavro".to_string();
        input.package_type = Some("appimage".to_string());
        assert_eq!(
            evaluate_install_preflight(&input).decision,
            InstallPreflightDecision::Proceed
        );

        input.package_type = Some("deb".to_string());
        let manual = evaluate_install_preflight(&input);
        assert_eq!(manual.decision, InstallPreflightDecision::ManualInstall);
        assert!(manual.requires_manual_install);
        assert_eq!(
            manual.recovery_action,
            InstallRecoveryAction::UsePackageManager
        );

        input.package_type = Some("unusable".to_string());
        assert_eq!(
            evaluate_install_preflight(&input).reason,
            InstallPreflightReason::PackageMarkerUnusable
        );

        input.package_type = Some("non-root".to_string());
        input.externally_managed = true;
        assert_eq!(
            evaluate_install_preflight(&input).reason,
            InstallPreflightReason::ExternallyManaged
        );
        input.externally_managed = false;
        input.read_only_volume = true;
        assert_eq!(
            evaluate_install_preflight(&input).reason,
            InstallPreflightReason::ReadOnlyVolume
        );
        input.read_only_volume = false;
        input.path_writable = false;
        assert_eq!(
            evaluate_install_preflight(&input).reason,
            InstallPreflightReason::InstallPathNotWritable
        );
        input.path_writable = true;
        input.platform = "plan9".to_string();
        assert_eq!(
            evaluate_install_preflight(&input).reason,
            InstallPreflightReason::UnsupportedPlatform
        );
    }

    #[test]
    fn rejects_bounded_manifest_requests_and_invalid_lines() {
        let oversized = "x".repeat(MAX_UPDATER_VERIFY_MANIFEST_BYTES + 1);
        let request: UpdaterVerifyRequest = serde_json::from_value(serde_json::json!({
            "op": "verify_downloaded_artifact",
            "downloadedFile": "/tmp/tavro.deb",
            "manifestText": oversized,
        }))
        .expect("request");
        let response = handle_updater_verify_request(request);
        assert_eq!(
            response.failure_kind,
            Some(ArtifactVerifyFailureKind::RequestTooLarge)
        );

        let mut output = Vec::new();
        let input = b"{bad json}\n";
        serve_updater_verify(input.as_slice(), &mut output).expect("serve");
        let line = String::from_utf8(output).expect("utf8");
        let response: serde_json::Value = serde_json::from_str(line.trim()).expect("response json");
        assert_eq!(response["ok"], serde_json::json!(false));

        let mut oversized = vec![b'x'; MAX_UPDATER_VERIFY_REQUEST_LINE_BYTES + 16];
        oversized.push(b'\n');
        oversized.extend_from_slice(b"{bad json}\n");
        let mut output = Vec::new();
        serve_updater_verify(oversized.as_slice(), &mut output).expect("serve bounded");
        let lines: Vec<serde_json::Value> = String::from_utf8(output)
            .expect("utf8")
            .lines()
            .map(|line| serde_json::from_str(line).expect("response json"))
            .collect();
        assert_eq!(lines.len(), 2);
        assert_eq!(lines[0]["ok"], serde_json::json!(false));
        assert!(
            lines[0]["error"]
                .as_str()
                .unwrap_or_default()
                .contains("exceeds")
        );
        assert_eq!(lines[1]["ok"], serde_json::json!(false));
    }
}
