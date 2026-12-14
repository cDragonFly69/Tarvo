pub mod updater_manifest;
pub mod updater_policy;
pub mod window_bounds;

pub use updater_manifest::{
    ManifestFileEntry, ParsedUpdateManifest, UpdateCheckAction, UpdaterPolicyRequest,
    UpdaterPolicyResponse, decide_update_check_action, decode_base64_strict, encode_base64,
    get_manifest_asset_names, handle_updater_policy_request, is_valid_sha512_base64,
    parse_update_manifest, resolve_expected_sha512, serve_updater_policy,
    verify_file_sha512_base64,
};
pub use updater_policy::{
    AUTO_UPDATE_CHECK_INTERVAL_MS, ApplyReleaseDelayResult, DatedReleaseTag, MAIN_RELEASE_REPO,
    ReleaseChannel, ReleaseSelectionDecision, TeamUpdateApproval, TeamUpdatePolicy,
    UpdateCheckVariant, apply_emergency_update_floor, apply_release_delay, compare_versions,
    get_delayed_update_wake_delay_ms, get_platform_manifest_name, get_release_repo_for_channel,
    get_version_channel, has_dedicated_release_repo, is_benign_check_failure,
    is_channel_supported_on_platform, is_github_release_transition_failure,
    is_missing_update_manifest_failure, is_perf_prerelease_tag, is_prerelease_version,
    is_release_assets_publishing_failure, is_release_old_enough, is_valid_version, manages_updates,
    normalize_tag_to_version, release_selection_policy, required_minimum_version,
    requires_manual_dev_channel_install, requires_team_release, same_team_update_policy,
    team_allows_update, update_delay_days_to_ms,
};
pub use window_bounds::{
    DEFAULT_FALLBACK_HEIGHT, DEFAULT_FALLBACK_WIDTH, DisplayWorkArea, PersistedWindowBoundsDecision,
    ResolveWindowBoundsInput, ResolvedWindowBounds, WindowBoundsRequest, WindowBoundsResponse,
    WindowRect, WindowSize, clamp_rect_to_display, handle_window_bounds_request,
    rect_has_visible_area_on_any_display, resolve_window_bounds, serve_window_bounds,
    validate_persisted_window_bounds,
};
