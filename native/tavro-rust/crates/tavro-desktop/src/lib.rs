pub mod browser_policy;
pub mod code_workbench;
pub mod menu_tray;
pub mod notification_policy;
pub mod password_vault;
pub mod startup_handshake;
pub mod updater_manifest;
pub mod updater_policy;
pub mod updater_verify;
pub mod window_bounds;
pub mod windows_metadata;

pub use browser_policy::{
    AGENT_BROWSER_TEXT_ARGUMENT_MAX_BYTES, BrowserPolicyRequest, BrowserPolicyResponse,
    BudgetedPageChange, GuestNavigationDecision, MAX_BROWSER_URL_BYTES, MAX_COOKIE_SCOPE_DOMAINS,
    MAX_SNAPSHOT_LINES, PopupIntentDecision, SNAPSHOT_LINE_CHARS, SNAPSHOT_PAGE_CHARS,
    SnapshotOptionsInput, TextArgumentBudgetResult, browser_site_permissions_for,
    budget_snapshot_lines, build_snapshot_args, check_text_argument_budget, clip_snapshot_line,
    domain_is_in_imported_scope, evaluate_guest_navigation, evaluate_popup_intent,
    handle_browser_policy_request, is_auto_granted_browser_session_permission,
    is_blank_browser_popup_url, is_oauth_authorization_url, normalize_browser_navigation_url,
    normalize_browser_popup_url, normalize_cookie_domain, read_page_change, serve_browser_policy,
    to_browser_external_app_url,
};
pub use code_workbench::{
    CodeAuthCookie, CodeExtensionManifestSummary, CodeServerCommand, CodeServerOpenRequest,
    CodeWorkbenchRequest, CodeWorkbenchResponse, MAX_CODE_PATH_LEN, MAX_CODE_PORT,
    MAX_CODE_SESSION_ID_LEN, MAX_DIRTY_FILE_LABEL_LEN, MAX_DIRTY_FILES_COUNT,
    MAX_EXTENSION_MANIFEST_ITEMS, accepts_code_bridge_upgrade, handle_code_workbench_request,
    is_code_workspace_navigation, parse_code_auth_cookie, parse_code_server_command,
    parse_code_server_open_request, path_inside_code_workspace, serve_code_workbench,
    validate_code_extension_state_message, validate_code_server_origin,
    validate_code_server_port_json, validate_code_session_id, validate_extension_manifest,
};
pub use password_vault::{
    BROWSER_PASSWORD_CSV_MAX_BYTES, BROWSER_PASSWORD_CSV_MAX_ROWS,
    BROWSER_PASSWORD_MAX_FIELD_LENGTH, BROWSER_PASSWORD_MAX_URL_LENGTH,
    BrowserPasswordCsvParseResult, BrowserPasswordCsvRow, BrowserPasswordMatchCandidate,
    BrowserPasswordMatchesResult, ExistingVaultKey, ImportMergeAction, ImportMergeCandidate,
    MAX_VAULT_ENTRIES, PasswordVaultRequest, PasswordVaultResponse, SaveDecisionResult,
    SavedLoginCandidate, VAULT_FORMAT, VaultValidationResult, decide_browser_password_save,
    handle_password_vault_request, match_browser_password_entries, parse_browser_password_csv,
    plan_password_import_merge, registrable_domain_of, serve_password_vault,
    to_browser_password_origin, validate_persisted_vault_envelope, validate_vault_index_json,
};

pub use menu_tray::{
    AcceleratorConflict, AcceleratorConflictResult, CheckForUpdatesAction,
    CheckForUpdatesModifiers, MAX_ACCELERATOR_ENTRIES, MAX_TRAY_BADGE_COUNT,
    MenuAcceleratorEntry, MenuRuleInput, MenuRuleResult, MenuTrayRequest, MenuTrayResponse,
    TrayStateInput, TrayStateReduction, detect_accelerator_conflicts,
    evaluate_check_for_updates_modifiers, evaluate_menu_state, handle_menu_tray_request,
    next_default_on_appearance_value, normalize_accelerator, reduce_tray_state, serve_menu_tray,
};
pub use notification_policy::{
    DEFAULT_NOTIFICATION_COOLDOWN_MS, MAX_QUIET_MINUTES_PER_DAY, MAX_RECENT_NOTIFICATION_KEYS,
    NotificationCooldownEntry, NotificationDeliveryDecision, NotificationDeliveryEvalInput,
    NotificationPolicyRequest, NotificationPolicyResponse, NotificationPolicySettings,
    QuietHoursWindow, compute_desktop_away, evaluate_notification_delivery,
    handle_notification_policy_request, is_agent_needs_input_alert, is_notification_source_enabled,
    is_urgent_needs_you, is_windows_focus_assist_profile_active, is_within_quiet_hours,
    parse_macos_focus_assertions, reserve_notification_cooldown, serve_notification_policy,
};
pub use windows_metadata::{
    CommandLineHealthRow, CommandLineRecoveryHealth, DpapiBlobMetadata, DpapiLocalStateKeyResult,
    DpapiUnprotectClassification, MAX_WINDOWS_PROCESS_ROWS, WindowsMetadataRequest,
    WindowsMetadataResponse, WindowsProcessIdentityRow, WindowsProcessRow,
    classify_dpapi_unprotect_result, evaluate_command_line_recovery_health,
    handle_windows_metadata_request, inspect_dpapi_blob_header,
    parse_chromium_local_state_dpapi_key, parse_windows_cim_process_rows, project_identity_rows,
    resolve_system32_exe_path, serve_windows_metadata,
};

pub use updater_manifest::{
    ManifestFileEntry, ParsedUpdateManifest, UpdateCheckAction, UpdaterPolicyRequest,
    UpdaterPolicyResponse, decide_update_check_action, decode_base64_strict, encode_base64,
    get_manifest_asset_names, handle_updater_policy_request, is_valid_sha512_base64,
    parse_update_manifest, resolve_expected_sha512, serve_updater_policy,
    verify_file_sha512_base64,
};
pub use updater_verify::{
    ArtifactRecoveryAction, ArtifactVerifyFailureKind, DEFAULT_MAX_DOWNLOAD_VERIFY_BYTES,
    InstallPreflightDecision, InstallPreflightInput, InstallPreflightPlatform,
    InstallPreflightReason, InstallPreflightResult, InstallRecoveryAction,
    LinuxPackageUnavailableReason, MAX_DOWNLOAD_VERIFY_BYTES_LIMIT,
    MAX_UPDATER_VERIFY_FILES, MAX_UPDATER_VERIFY_MANIFEST_BYTES, MAX_UPDATER_VERIFY_PATH_BYTES,
    MAX_UPDATER_VERIFY_WARNINGS, UpdaterVerifyRequest, UpdaterVerifyResponse,
    WindowsInstallDirectoryStatus, evaluate_install_preflight, handle_updater_verify_request,
    serve_updater_verify,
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
pub use startup_handshake::{
    STARTUP_HANDSHAKE_MAX_OPS, STARTUP_HANDSHAKE_MAX_REQUEST_BYTES,
    evaluate_startup_handshake_line, serve_startup_handshake,
};
pub use window_bounds::{
    DEFAULT_FALLBACK_HEIGHT, DEFAULT_FALLBACK_WIDTH, DisplayWorkArea, PersistedWindowBoundsDecision,
    ResolveWindowBoundsInput, ResolvedWindowBounds, WindowBoundsRequest, WindowBoundsResponse,
    WindowRect, WindowSize, clamp_rect_to_display, handle_window_bounds_request,
    rect_has_visible_area_on_any_display, resolve_window_bounds, serve_window_bounds,
    validate_persisted_window_bounds,
};
