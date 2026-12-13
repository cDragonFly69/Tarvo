// Pure, bounded model catalog normalization, deduplication, and merging (7.1).
// Preserves TS `agent-model-catalog-models.ts` and `agent-model-catalog-configured-row.ts` semantics.

use crate::quota_response::trim_js;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::{BTreeMap, HashSet};

pub const MAX_MODEL_CATALOG_ITEMS: usize = 4096;

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OptionChoice {
    pub value: String,
    pub label: String,
    #[serde(flatten)]
    pub extra: BTreeMap<String, Value>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ModelOption {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub resolved_model: Option<Value>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub efforts_known: Option<bool>,
    pub id: String,
    pub label: String,
    #[serde(default)]
    pub is_default: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub default_effort: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub declared_default_effort: Option<Value>,
    #[serde(default)]
    pub efforts: Vec<OptionChoice>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub chat_efforts: Option<Vec<OptionChoice>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub supports_fast_mode: Option<bool>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub default_fast_mode: Option<bool>,
    #[serde(flatten)]
    pub extra: BTreeMap<String, Value>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ModelCatalogListing {
    pub models: Vec<ModelOption>,
    #[serde(default)]
    pub at: i64,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ConfiguredDefault {
    pub model_id: String,
    #[serde(default)]
    pub same_model_ids: Option<Vec<String>>,
    #[serde(default)]
    pub effort: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ConfiguredChoice {
    pub model_id: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub same_model_ids: Option<Vec<String>>,
}

fn dedupe_choices(choices: Vec<OptionChoice>) -> Vec<OptionChoice> {
    let mut seen = HashSet::new();
    let mut out = Vec::with_capacity(choices.len());
    for mut choice in choices {
        let trimmed = trim_js(&choice.value);
        if trimmed.is_empty() {
            continue;
        }
        if trimmed.len() != choice.value.len() {
            choice.value = trimmed.to_string();
        }
        if seen.insert(choice.value.clone()) {
            out.push(choice);
        }
    }
    out
}

/// Normalizes IDs/labels with JS whitespace trimming, deduplicates by `id` (preserving order),
/// and enforces `MAX_MODEL_CATALOG_ITEMS`.
pub fn normalize_and_dedupe_models(models: Vec<ModelOption>) -> Vec<ModelOption> {
    let mut seen = HashSet::new();
    let mut out = Vec::with_capacity(models.len().min(MAX_MODEL_CATALOG_ITEMS));
    for mut model in models {
        let trimmed_id = trim_js(&model.id);
        if trimmed_id.is_empty() {
            continue;
        }
        if trimmed_id.len() != model.id.len() {
            model.id = trimmed_id.to_string();
        }
        let trimmed_label = trim_js(&model.label);
        if !trimmed_label.is_empty() && trimmed_label.len() != model.label.len() {
            model.label = trimmed_label.to_string();
        }
        model.efforts = dedupe_choices(model.efforts);
        if let Some(chat_efforts) = model.chat_efforts {
            model.chat_efforts = Some(dedupe_choices(chat_efforts));
        }
        if seen.insert(model.id.clone()) {
            out.push(model);
            if out.len() >= MAX_MODEL_CATALOG_ITEMS {
                break;
            }
        }
    }
    out
}

fn structured_model_efforts(model: &ModelOption) -> &[OptionChoice] {
    model.chat_efforts.as_deref().unwrap_or(&model.efforts)
}

/// Rust port of `mergedAgentModelCatalogModels` with bounded deduplication.
pub fn merged_agent_model_catalog_models(
    discovered: Option<&ModelCatalogListing>,
    live: Option<&ModelCatalogListing>,
    configured: Option<&ConfiguredDefault>,
    model_specific_efforts: bool,
) -> Vec<ModelOption> {
    let live_is_newer = match (discovered, live) {
        (_, None) => false,
        (None, Some(_)) => true,
        (Some(d), Some(l)) => l.at >= d.at,
    };
    let newer = if live_is_newer { live } else { discovered };
    let older = if live_is_newer { discovered } else { live };
    let Some(newer_listing) = newer else {
        return Vec::new();
    };

    let mut seen = HashSet::new();
    let mut out = Vec::with_capacity(newer_listing.models.len().min(MAX_MODEL_CATALOG_ITEMS));

    for model in &newer_listing.models {
        if model.id.is_empty() || !seen.insert(model.id.clone()) {
            continue;
        }
        let listed = discovered.and_then(|d| d.models.iter().find(|e| e.id == model.id));
        let reported = live.and_then(|l| l.models.iter().find(|e| e.id == model.id));
        let older_model = older.and_then(|o| o.models.iter().find(|e| e.id == model.id));
        let older_efforts: &[OptionChoice] = older_model.map(|m| m.efforts.as_slice()).unwrap_or(&[]);

        let runs_configured = configured.is_some_and(|c| {
            c.model_id == model.id
                || c.same_model_ids
                    .as_ref()
                    .is_some_and(|ids| ids.iter().any(|id| id == &model.id))
        });
        let configured_effort = if runs_configured {
            configured.and_then(|c| c.effort.as_deref())
        } else {
            None
        };
        let offers_configured = |menu: &[OptionChoice]| -> bool {
            configured_effort.is_some_and(|ce| menu.iter().any(|choice| choice.value == ce))
        };

        let keeps_chat_menu = older.is_some_and(|o| {
            live.is_some_and(|l| std::ptr::eq(o, l))
                && !offers_configured(&model.efforts)
                && offers_configured(older_efforts)
        });

        let picked = if model_specific_efforts {
            if model.efforts_known == Some(false) {
                older_model.unwrap_or(model)
            } else {
                model
            }
        } else if let Some(om) = older_model
            && model.efforts_known != om.efforts_known
        {
            if model.efforts_known == Some(false) {
                om
            } else {
                model
            }
        } else if !structured_model_efforts(model).is_empty() && !keeps_chat_menu {
            model
        } else {
            older_model.unwrap_or(model)
        };

        let efforts = if model_specific_efforts && picked.efforts_known == Some(false) {
            Vec::new()
        } else {
            picked.efforts.clone()
        };
        let chat_efforts = if picked.efforts == efforts {
            picked.chat_efforts.clone()
        } else {
            None
        };
        let efforts_known = if picked.efforts_known == Some(false) {
            Some(false)
        } else {
            None
        };

        let default_effort = [
            configured_effort,
            listed.and_then(|m| m.default_effort.as_deref()),
            reported.and_then(|m| m.default_effort.as_deref()),
        ]
        .into_iter()
        .flatten()
        .find(|effort| efforts.iter().any(|choice| choice.value == *effort))
        .map(ToString::to_string);

        let observation = [Some(model), older_model]
            .into_iter()
            .flatten()
            .find_map(|row| row.declared_default_effort.as_ref());

        let declared_default_effort = observation.map(|obs| match obs.as_str() {
            Some(s) if efforts.iter().any(|choice| choice.value == s) => Value::String(s.to_string()),
            _ => Value::Null,
        });

        let is_default = if let Some(cfg) = configured {
            model.id == cfg.model_id
        } else if discovered.is_some() {
            listed.is_some_and(|m| m.is_default)
        } else {
            model.is_default
        };

        let supports_fast_mode = model
            .supports_fast_mode
            .or_else(|| older_model.and_then(|m| m.supports_fast_mode));
        let default_fast_mode = model
            .default_fast_mode
            .or_else(|| older_model.and_then(|m| m.default_fast_mode));

        out.push(ModelOption {
            resolved_model: model.resolved_model.clone(),
            efforts_known,
            id: model.id.clone(),
            label: model.label.clone(),
            is_default,
            default_effort,
            declared_default_effort,
            efforts,
            chat_efforts,
            supports_fast_mode,
            default_fast_mode,
            extra: model.extra.clone(),
        });

        if out.len() >= MAX_MODEL_CATALOG_ITEMS {
            break;
        }
    }

    out
}

/// Rust port of `configuredCatalogChoice`.
pub fn configured_catalog_choice(
    models: &[ModelOption],
    configured_model: Option<&str>,
) -> Option<ConfiguredChoice> {
    let configured_model = configured_model.filter(|s| !s.is_empty())?;
    let named_row = models
        .iter()
        .find(|row| row.id == configured_model)
        .or_else(|| {
            models.iter().find(|row| {
                row.resolved_model
                    .as_ref()
                    .and_then(|v| v.as_str())
                    == Some(configured_model)
            })
        });

    let configured_row = named_row
        .and_then(|nr| {
            let resolved = nr.resolved_model.as_ref().and_then(|v| v.as_str())?;
            if resolved != nr.id {
                models.iter().find(|row| row.id == resolved)
            } else {
                None
            }
        })
        .or(named_row);

    let model_id = configured_row
        .map(|r| r.id.clone())
        .unwrap_or_else(|| configured_model.to_string());

    let same_model_ids: Vec<String> = models
        .iter()
        .filter(|row| {
            row.id != model_id
                && row.resolved_model.as_ref().and_then(|v| v.as_str()) == Some(model_id.as_str())
        })
        .map(|row| row.id.clone())
        .collect();

    Some(ConfiguredChoice {
        model_id,
        same_model_ids: if same_model_ids.is_empty() {
            None
        } else {
            Some(same_model_ids)
        },
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn model(id: &str, efforts: &[&str]) -> ModelOption {
        ModelOption {
            resolved_model: None,
            efforts_known: None,
            id: id.to_string(),
            label: id.to_string(),
            is_default: false,
            default_effort: None,
            declared_default_effort: None,
            efforts: efforts
                .iter()
                .map(|e| OptionChoice {
                    value: (*e).to_string(),
                    label: (*e).to_string(),
                    extra: BTreeMap::new(),
                })
                .collect(),
            chat_efforts: None,
            supports_fast_mode: None,
            default_fast_mode: None,
            extra: BTreeMap::new(),
        }
    }

    #[test]
    fn normalizes_and_deduplicates_models() {
        let input = vec![
            model("  claude-sonnet-4  ", &["low", "low", "high"]),
            model("claude-sonnet-4", &["medium"]),
            model("   ", &["low"]),
        ];
        let out = normalize_and_dedupe_models(input);
        assert_eq!(out.len(), 1);
        assert_eq!(out[0].id, "claude-sonnet-4");
        assert_eq!(out[0].efforts.len(), 2);
    }

    #[test]
    fn merges_discovered_and_live_with_configured_default() {
        let discovered = ModelCatalogListing {
            at: 100,
            models: vec![model("m1", &["low", "high"]), model("m2", &["medium"])],
        };
        let live = ModelCatalogListing {
            at: 200,
            models: vec![model("m1", &[]), model("m2", &["medium"])],
        };
        let cfg = ConfiguredDefault {
            model_id: "m1".to_string(),
            same_model_ids: None,
            effort: Some("high".to_string()),
        };
        let merged = merged_agent_model_catalog_models(Some(&discovered), Some(&live), Some(&cfg), false);
        assert_eq!(merged.len(), 2);
        assert!(merged[0].is_default);
        assert_eq!(merged[0].efforts.len(), 2);
        assert_eq!(merged[0].default_effort.as_deref(), Some("high"));
    }

    #[test]
    fn resolves_configured_catalog_choice_with_aliases() {
        let mut alias = model("sonnet-latest", &[]);
        alias.resolved_model = Some(Value::String("claude-sonnet-4".to_string()));
        let base = model("claude-sonnet-4", &[]);
        let choice = configured_catalog_choice(&[alias, base], Some("sonnet-latest")).unwrap();
        assert_eq!(choice.model_id, "claude-sonnet-4");
        assert_eq!(choice.same_model_ids, Some(vec!["sonnet-latest".to_string()]));
    }
}
