use crate::{Event, UsageError, event::RawField};
use serde::{Deserialize, Serialize, ser::SerializeMap};

#[derive(Debug, Clone, Copy, Deserialize, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Provider {
    Codex,
    Opencode,
    Muse,
}

#[derive(Debug, Clone, Copy)]
pub(crate) enum Metric {
    Codex {
        inferred: bool,
        input: f64,
        cached: f64,
        output: f64,
    },
    Opencode {
        cost: Option<f64>,
        unpriced: bool,
        written: f64,
    },
    Muse,
}

impl Provider {
    pub(crate) fn empty(self) -> Metric {
        match self {
            Self::Codex => Metric::Codex {
                inferred: false,
                input: 0.0,
                cached: 0.0,
                output: 0.0,
            },
            Self::Opencode => Metric::Opencode {
                cost: None,
                unpriced: false,
                written: 0.0,
            },
            Self::Muse => Metric::Muse,
        }
    }

    pub(crate) fn metric(self, event: &Event) -> Result<Metric, UsageError> {
        let required_number = |field: RawField, key: &str| match field {
            RawField::Number(value) => Ok(value),
            _ => Err(UsageError::InvalidEvent(format!("{key} must be a number"))),
        };
        Ok(match self {
            Self::Codex => Metric::Codex {
                inferred: match event.has_inferred_pricing {
                    RawField::Bool(value) => value,
                    _ => {
                        return Err(UsageError::InvalidEvent(
                            "hasInferredPricing must be a boolean".into(),
                        ));
                    }
                },
                input: required_number(event.long_context_input_tokens, "longContextInputTokens")?,
                cached: required_number(
                    event.long_context_cached_input_tokens,
                    "longContextCachedInputTokens",
                )?,
                output: required_number(
                    event.long_context_output_tokens,
                    "longContextOutputTokens",
                )?,
            },
            Self::Opencode => {
                let cost = match event.estimated_cost_usd {
                    RawField::Missing => {
                        return Err(UsageError::InvalidEvent(
                            "estimatedCostUsd is required".into(),
                        ));
                    }
                    RawField::Null => None,
                    RawField::Number(value) => Some(value),
                    _ => {
                        return Err(UsageError::InvalidEvent(
                            "estimatedCostUsd must be a number or null".into(),
                        ));
                    }
                };
                let written = match event.cache_write_input_tokens {
                    RawField::Missing | RawField::Null => 0.0,
                    RawField::Number(value) => value,
                    _ => {
                        return Err(UsageError::InvalidEvent(
                            "cacheWriteInputTokens must be a number".into(),
                        ));
                    }
                };
                Metric::Opencode {
                    cost,
                    unpriced: cost.is_none() && event.total_tokens > 0.0,
                    written,
                }
            }
            Self::Muse => Metric::Muse,
        })
    }
}

impl Metric {
    pub(crate) fn cache_written(self) -> f64 {
        match self {
            Self::Opencode { written, .. } => written,
            _ => 0.0,
        }
    }

    pub(crate) fn field_count(self) -> usize {
        match self {
            Self::Codex { .. } => 4,
            Self::Opencode { .. } => 3,
            Self::Muse => 0,
        }
    }

    pub(crate) fn fold(&mut self, metric: &Self) {
        match (self, metric) {
            (
                Self::Codex {
                    inferred,
                    input,
                    cached,
                    output,
                },
                Self::Codex {
                    inferred: other_inferred,
                    input: other_input,
                    cached: other_cached,
                    output: other_output,
                },
            ) => {
                *inferred |= other_inferred;
                *input += other_input;
                *cached += other_cached;
                *output += other_output;
            }
            (
                Self::Opencode {
                    cost,
                    unpriced,
                    written,
                },
                Self::Opencode {
                    cost: other_cost,
                    unpriced: other_unpriced,
                    written: other_written,
                },
            ) => {
                if let Some(value) = other_cost {
                    *cost = Some(cost.unwrap_or(0.0) + value);
                }
                *unpriced |= other_unpriced;
                *written += other_written;
            }
            (Self::Muse, Self::Muse) => {}
            _ => unreachable!("an aggregation has exactly one provider"),
        }
    }

    pub(crate) fn serialize_fields<M: SerializeMap>(self, map: &mut M) -> Result<(), M::Error> {
        match self {
            Self::Codex {
                inferred,
                input,
                cached,
                output,
            } => {
                map.serialize_entry("hasInferredPricing", &inferred)?;
                map.serialize_entry("longContextInputTokens", &input)?;
                map.serialize_entry("longContextCachedInputTokens", &cached)?;
                map.serialize_entry("longContextOutputTokens", &output)?;
            }
            Self::Opencode {
                cost,
                unpriced,
                written,
            } => {
                map.serialize_entry("estimatedCostUsd", &cost)?;
                map.serialize_entry("hasUnpricedUsage", &unpriced)?;
                map.serialize_entry("cacheWriteInputTokens", &written)?;
            }
            Self::Muse => {}
        }
        Ok(())
    }
}
