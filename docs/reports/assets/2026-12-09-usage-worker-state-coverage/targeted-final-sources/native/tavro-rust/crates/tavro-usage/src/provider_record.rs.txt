use crate::{Event, codex_delta::RawUsage, event::RawField};
use serde::{Deserialize, Serialize};

pub(crate) const MAX_PARSED_EVENT_BYTES: usize = 16 * 1024 * 1024;
const EVENT_FIELDS_OVERHEAD: usize = 512;

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CodexPricing {
    pub has_inferred_pricing: bool,
    pub long_context_input_tokens: f64,
    pub long_context_cached_input_tokens: f64,
    pub long_context_output_tokens: f64,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OpenCodePricing {
    pub time_precision: &'static str,
    pub estimated_cost_usd: Option<f64>,
    pub cache_write_input_tokens: f64,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ParsedUsageEvent {
    pub session_id: String,
    pub timestamp: String,
    pub event_key: String,
    pub cwd: Option<String>,
    pub model: Option<String>,
    #[serde(flatten)]
    pub tokens: RawUsage,
    #[serde(flatten)]
    pub codex: Option<CodexPricing>,
    #[serde(flatten)]
    pub opencode: Option<OpenCodePricing>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(crate) struct Attribution {
    pub index: usize,
    day: String,
    project_key: String,
    project_label: String,
    repo_id: Option<String>,
    worktree_id: Option<String>,
}

impl ParsedUsageEvent {
    pub(crate) fn retained_size(&self) -> usize {
        self.session_id.len()
            + self.timestamp.len()
            + self.event_key.len()
            + self.cwd.as_ref().map_or(0, String::len)
            + self.model.as_ref().map_or(0, String::len)
            + EVENT_FIELDS_OVERHEAD
    }

    pub(crate) fn attribute(self, attribution: Attribution) -> Event {
        let pricing = self.codex;
        Event {
            session_id: self.session_id,
            timestamp: self.timestamp,
            model: self.model,
            day: attribution.day,
            project_key: attribution.project_key,
            project_label: attribution.project_label,
            repo_id: attribution.repo_id,
            worktree_id: attribution.worktree_id,
            input_tokens: self.tokens.input_tokens,
            cached_input_tokens: self.tokens.cached_input_tokens,
            output_tokens: self.tokens.output_tokens,
            reasoning_output_tokens: self.tokens.reasoning_output_tokens,
            total_tokens: self.tokens.total_tokens,
            time_precision: self.opencode.as_ref().map(|p| p.time_precision.into()),
            has_inferred_pricing: pricing.as_ref().map_or(RawField::Missing, |p| {
                RawField::Bool(p.has_inferred_pricing)
            }),
            long_context_input_tokens: pricing.as_ref().map_or(RawField::Missing, |p| {
                RawField::Number(p.long_context_input_tokens)
            }),
            long_context_cached_input_tokens: pricing.as_ref().map_or(RawField::Missing, |p| {
                RawField::Number(p.long_context_cached_input_tokens)
            }),
            long_context_output_tokens: pricing.as_ref().map_or(RawField::Missing, |p| {
                RawField::Number(p.long_context_output_tokens)
            }),
            estimated_cost_usd: self.opencode.as_ref().map_or(RawField::Missing, |p| {
                p.estimated_cost_usd
                    .map_or(RawField::Null, RawField::Number)
            }),
            cache_write_input_tokens: self.opencode.as_ref().map_or(RawField::Missing, |p| {
                RawField::Number(p.cache_write_input_tokens)
            }),
        }
    }
}
