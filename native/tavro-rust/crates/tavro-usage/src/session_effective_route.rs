use serde::{Deserialize, Serialize};

const ANTIGRAVITY_ACCOUNT_PREFIX: &str = "antigravity-account:";
const SUBSCRIPTION_ACCOUNT_PREFIX: &str = "account:";
const LEGACY_SUBSCRIPTION_ACCOUNT_PREFIX: &str = "sub-";

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EffectiveRouteCandidate {
    pub app: String,
    pub provider_id: String,
    pub model: String,
    #[serde(default)]
    pub effort: Option<String>,
}

#[derive(Debug, Clone, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EffectiveSessionOptions {
    #[serde(default)]
    pub model: Option<String>,
    #[serde(default)]
    pub effort: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EffectiveProviderSummary {
    pub id: String,
    pub name: String,
    #[serde(default)]
    pub current: bool,
    #[serde(default)]
    pub authentication: Option<String>,
    #[serde(default)]
    pub subscription: Option<bool>,
    #[serde(default)]
    pub default_model: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EffectiveNativeAccount {
    pub kind: String,
    #[serde(default)]
    pub email: Option<String>,
    #[serde(default)]
    pub display_name: Option<String>,
    #[serde(default)]
    pub account_id: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EffectiveAntigravityAccount {
    pub id: String,
    #[serde(default)]
    pub email: Option<String>,
    #[serde(default)]
    pub subject: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SessionEffectiveRouteInput {
    pub agent: String,
    #[serde(default)]
    pub route: Option<EffectiveRouteCandidate>,
    #[serde(default)]
    pub session_options: Option<EffectiveSessionOptions>,
    #[serde(default)]
    pub snapshot_model_id: Option<String>,
    #[serde(default)]
    pub fallback_model_id: Option<String>,
    #[serde(default)]
    pub providers: Vec<EffectiveProviderSummary>,
    #[serde(default)]
    pub native_account: Option<EffectiveNativeAccount>,
    #[serde(default)]
    pub antigravity_active_account: Option<EffectiveAntigravityAccount>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SessionEffectiveRouteResolution {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub model_id: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub effort: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub provider_id: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub provider_label: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub account_id: Option<String>,
    pub source: String,
}

fn non_empty(value: Option<&str>) -> Option<String> {
    value
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string)
}

fn extract_account_id(
    provider_id: Option<&str>,
    native_account: Option<&EffectiveNativeAccount>,
) -> Option<String> {
    if let Some(pid) = provider_id {
        if let Some(rest) = pid.strip_prefix(ANTIGRAVITY_ACCOUNT_PREFIX) {
            let trimmed = rest.trim();
            if !trimmed.is_empty() && trimmed != "current" {
                return Some(trimmed.to_string());
            }
        }
        if let Some(rest) = pid
            .strip_prefix(SUBSCRIPTION_ACCOUNT_PREFIX)
            .or_else(|| pid.strip_prefix(LEGACY_SUBSCRIPTION_ACCOUNT_PREFIX))
        {
            let trimmed = rest.trim();
            if !trimmed.is_empty() {
                return Some(trimmed.to_string());
            }
        }
    }
    native_account.and_then(|acc| non_empty(acc.account_id.as_deref()))
}

fn is_account_provider(provider: &EffectiveProviderSummary) -> bool {
    provider.subscription == Some(true)
        || provider.authentication.as_deref() == Some("official")
        || provider.id.starts_with(SUBSCRIPTION_ACCOUNT_PREFIX)
        || provider.id.starts_with(ANTIGRAVITY_ACCOUNT_PREFIX)
        || provider
            .id
            .strip_prefix(LEGACY_SUBSCRIPTION_ACCOUNT_PREFIX)
            .is_some_and(|rest| !rest.trim().is_empty())
}

fn is_api_provider(provider: &EffectiveProviderSummary) -> bool {
    provider.authentication.as_deref() == Some("api") && !is_account_provider(provider)
}

fn provider_account_id(
    provider: &EffectiveProviderSummary,
    native_account: Option<&EffectiveNativeAccount>,
) -> Option<String> {
    if is_api_provider(provider) {
        return None;
    }
    extract_account_id(Some(&provider.id), native_account)
}

fn native_account_label(native_account: Option<&EffectiveNativeAccount>) -> Option<String> {
    let acc = native_account?;
    if acc.kind != "account" {
        return None;
    }
    non_empty(acc.display_name.as_deref()).or_else(|| non_empty(acc.email.as_deref()))
}

fn antigravity_account_label(acc: &EffectiveAntigravityAccount) -> Option<String> {
    non_empty(acc.email.as_deref()).or_else(|| non_empty(acc.subject.as_deref()))
}

pub fn resolve_session_effective_route(
    input: &SessionEffectiveRouteInput,
) -> SessionEffectiveRouteResolution {
    let route = input.route.as_ref();
    let opts = input.session_options.as_ref();
    let native_account = input.native_account.as_ref();

    let mut matched_provider: Option<&EffectiveProviderSummary> = None;
    let mut provider_id: Option<String> = None;
    let mut provider_label: Option<String> = None;
    let mut account_id: Option<String> = None;
    let mut source = "fallback";

    if let Some(r) = route {
        let rid = non_empty(Some(&r.provider_id));
        if let Some(ref id) = rid {
            provider_id = Some(id.clone());
            if let Some(found) = input.providers.iter().find(|p| p.id == *id) {
                matched_provider = Some(found);
                provider_label = non_empty(Some(&found.name));
                account_id = provider_account_id(found, native_account);
            } else if id.starts_with(ANTIGRAVITY_ACCOUNT_PREFIX) {
                account_id = extract_account_id(Some(id), native_account);
                provider_label = input
                    .antigravity_active_account
                    .as_ref()
                    .and_then(antigravity_account_label)
                    .or_else(|| native_account_label(native_account));
            } else {
                // A pending catalog must not attach the previous login to a new explicit route.
                account_id = extract_account_id(Some(id), None);
            }
            source = "cc_switch_route";
        }
    }

    // Both catalogs can have a current entry. The running Codex home determines which applies.
    let codex_auth = native_account
        .filter(|_| input.agent == "codex")
        .map(|account| account.kind.as_str());
    let defaults = if input.agent == "antigravity" {
        &[][..]
    } else {
        input.providers.as_slice()
    };
    if provider_id.is_none() {
        if input.agent == "antigravity"
            && let Some(agy) = input.antigravity_active_account.as_ref()
        {
            let agy_id = non_empty(Some(&agy.id)).unwrap_or_else(|| "current".to_string());
            provider_id = Some(format!("{ANTIGRAVITY_ACCOUNT_PREFIX}{agy_id}"));
            provider_label = antigravity_account_label(agy);
            account_id = if agy_id == "current" {
                None
            } else {
                Some(agy_id)
            };
            source = "antigravity_account";
        } else if let Some(current_provider) = match codex_auth {
            Some("api-key") => defaults.iter().find(|p| p.current && is_api_provider(p)),
            Some("account") => {
                let bound_id = native_account.and_then(|account| account.account_id.as_deref());
                defaults.iter().find(|p| {
                    is_account_provider(p)
                        && bound_id.map_or(p.current, |id| {
                            extract_account_id(Some(&p.id), None).as_deref() == Some(id)
                        })
                })
            }
            _ => defaults
                .iter()
                .find(|p| p.current && is_account_provider(p))
                .or_else(|| defaults.iter().find(|p| p.current)),
        } {
            matched_provider = Some(current_provider);
            provider_id = Some(current_provider.id.clone());
            provider_label = non_empty(Some(&current_provider.name));
            account_id = provider_account_id(current_provider, native_account);
            source = "provider_default";
        } else if let Some(label) = native_account_label(native_account) {
            provider_label = Some(label);
            account_id = native_account.and_then(|a| non_empty(a.account_id.as_deref()));
            source = "native_account";
        } else if !matches!(codex_auth, Some("api-key" | "account"))
            && defaults.len() == 1
            && is_account_provider(&defaults[0])
        {
            let only = &defaults[0];
            matched_provider = Some(only);
            provider_id = Some(only.id.clone());
            provider_label = non_empty(Some(&only.name));
            account_id = provider_account_id(only, native_account);
            source = "provider_default";
        }
    }

    let route_model = route.and_then(|r| non_empty(Some(&r.model)));
    let opt_model = opts.and_then(|o| non_empty(o.model.as_deref()));
    let snap_model = non_empty(input.snapshot_model_id.as_deref());
    let provider_default_model =
        matched_provider.and_then(|p| non_empty(p.default_model.as_deref()));
    let fallback_model = non_empty(input.fallback_model_id.as_deref());

    let model_id = route_model
        .or_else(|| {
            if opt_model.is_some() && source == "fallback" {
                source = "session_options";
            }
            opt_model
        })
        .or(snap_model)
        .or(provider_default_model)
        .or(fallback_model);

    let effort = route
        .and_then(|r| non_empty(r.effort.as_deref()))
        .or_else(|| opts.and_then(|o| non_empty(o.effort.as_deref())));

    SessionEffectiveRouteResolution {
        model_id,
        effort,
        provider_id,
        provider_label,
        account_id,
        source: source.to_string(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn resolves_bot_dispatched_codex_session_from_options_and_subscription_account() {
        let res = resolve_session_effective_route(&SessionEffectiveRouteInput {
            agent: "codex".to_string(),
            route: None,
            session_options: Some(EffectiveSessionOptions {
                model: Some("gpt-5.4".to_string()),
                effort: Some("high".to_string()),
            }),
            snapshot_model_id: None,
            fallback_model_id: Some("gpt-5.3-codex".to_string()),
            providers: vec![EffectiveProviderSummary {
                id: "sub-acct-42".to_string(),
                name: "dev@example.com".to_string(),
                current: true,
                authentication: Some("official".to_string()),
                subscription: Some(true),
                default_model: None,
            }],
            native_account: Some(EffectiveNativeAccount {
                kind: "account".to_string(),
                email: Some("dev@example.com".to_string()),
                display_name: None,
                account_id: Some("acct-42".to_string()),
            }),
            antigravity_active_account: None,
        });

        assert_eq!(res.model_id.as_deref(), Some("gpt-5.4"));
        assert_eq!(res.effort.as_deref(), Some("high"));
        assert_eq!(res.provider_id.as_deref(), Some("sub-acct-42"));
        assert_eq!(res.provider_label.as_deref(), Some("dev@example.com"));
        assert_eq!(res.account_id.as_deref(), Some("acct-42"));
    }

    #[test]
    fn matches_unmarked_legacy_sub_provider_by_bound_account_id() {
        let res = resolve_session_effective_route(&SessionEffectiveRouteInput {
            agent: "codex".to_string(),
            route: None,
            session_options: None,
            snapshot_model_id: None,
            fallback_model_id: None,
            providers: vec![
                EffectiveProviderSummary {
                    id: "ccs-api-current".to_string(),
                    name: "Relay".to_string(),
                    current: true,
                    authentication: Some("api".to_string()),
                    subscription: None,
                    default_model: None,
                },
                EffectiveProviderSummary {
                    id: "sub-legacy-7".to_string(),
                    name: "legacy@example.com".to_string(),
                    current: false,
                    authentication: None,
                    subscription: None,
                    default_model: None,
                },
            ],
            native_account: Some(EffectiveNativeAccount {
                kind: "account".to_string(),
                email: Some("legacy@example.com".to_string()),
                display_name: None,
                account_id: Some("legacy-7".to_string()),
            }),
            antigravity_active_account: None,
        });

        assert_eq!(res.provider_id.as_deref(), Some("sub-legacy-7"));
        assert_eq!(res.provider_label.as_deref(), Some("legacy@example.com"));
        assert_eq!(res.account_id.as_deref(), Some("legacy-7"));
        assert_eq!(res.source, "provider_default");
    }

    #[test]
    fn selects_single_unmarked_legacy_sub_provider_without_native_account() {
        let res = resolve_session_effective_route(&SessionEffectiveRouteInput {
            agent: "codex".to_string(),
            route: None,
            session_options: None,
            snapshot_model_id: None,
            fallback_model_id: None,
            providers: vec![EffectiveProviderSummary {
                id: "sub-legacy-9".to_string(),
                name: "solo@example.com".to_string(),
                current: false,
                authentication: None,
                subscription: None,
                default_model: None,
            }],
            native_account: None,
            antigravity_active_account: None,
        });

        assert_eq!(res.provider_id.as_deref(), Some("sub-legacy-9"));
        assert_eq!(res.provider_label.as_deref(), Some("solo@example.com"));
        assert_eq!(res.account_id.as_deref(), Some("legacy-9"));
        assert_eq!(res.source, "provider_default");
    }

    #[test]
    fn resolves_explicit_cc_switch_route_over_fallback() {
        let res = resolve_session_effective_route(&SessionEffectiveRouteInput {
            agent: "claude".to_string(),
            route: Some(EffectiveRouteCandidate {
                app: "claude".to_string(),
                provider_id: "ccs-provider-1".to_string(),
                model: "claude-opus-4-6".to_string(),
                effort: Some("max".to_string()),
            }),
            session_options: Some(EffectiveSessionOptions {
                model: Some("claude-sonnet-4-5".to_string()),
                effort: Some("medium".to_string()),
            }),
            snapshot_model_id: None,
            fallback_model_id: None,
            providers: vec![EffectiveProviderSummary {
                id: "ccs-provider-1".to_string(),
                name: "Anthropic Relay".to_string(),
                current: false,
                authentication: Some("api".to_string()),
                subscription: None,
                default_model: None,
            }],
            native_account: None,
            antigravity_active_account: None,
        });

        assert_eq!(res.model_id.as_deref(), Some("claude-opus-4-6"));
        assert_eq!(res.effort.as_deref(), Some("max"));
        assert_eq!(res.provider_id.as_deref(), Some("ccs-provider-1"));
        assert_eq!(res.provider_label.as_deref(), Some("Anthropic Relay"));
        assert_eq!(res.source, "cc_switch_route");
    }

    #[test]
    fn resolves_antigravity_active_account_without_cc_switch_route() {
        let res = resolve_session_effective_route(&SessionEffectiveRouteInput {
            agent: "antigravity".to_string(),
            route: None,
            session_options: Some(EffectiveSessionOptions {
                model: Some("gemini-3.1-pro".to_string()),
                effort: None,
            }),
            snapshot_model_id: None,
            fallback_model_id: None,
            providers: vec![],
            native_account: None,
            antigravity_active_account: Some(EffectiveAntigravityAccount {
                id: "agy-user-9".to_string(),
                email: Some("owner@gmail.com".to_string()),
                subject: Some("sub-9".to_string()),
            }),
        });

        assert_eq!(res.model_id.as_deref(), Some("gemini-3.1-pro"));
        assert_eq!(
            res.provider_id.as_deref(),
            Some("antigravity-account:agy-user-9")
        );
        assert_eq!(res.provider_label.as_deref(), Some("owner@gmail.com"));
        assert_eq!(res.account_id.as_deref(), Some("agy-user-9"));
        assert_eq!(res.source, "antigravity_account");
    }
}
