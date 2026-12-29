use crate::UsageError;
use serde::{
    Deserialize, Deserializer,
    de::{IgnoredAny, MapAccess, SeqAccess, Visitor},
};
use std::fmt;

pub(crate) const RETENTION_MS: i64 = 48 * 60 * 60 * 1000;

#[derive(Debug, Clone, Copy, Default)]
pub(crate) enum RawField {
    #[default]
    Missing,
    Null,
    Bool(bool),
    Number(f64),
    Other,
}

impl<'de> Deserialize<'de> for RawField {
    fn deserialize<D: Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
        struct RawFieldVisitor;

        impl<'de> Visitor<'de> for RawFieldVisitor {
            type Value = RawField;

            fn expecting(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
                formatter.write_str("any JSON value")
            }

            fn visit_bool<E>(self, value: bool) -> Result<Self::Value, E> {
                Ok(RawField::Bool(value))
            }

            fn visit_i64<E>(self, value: i64) -> Result<Self::Value, E> {
                Ok(RawField::Number(value as f64))
            }

            fn visit_u64<E>(self, value: u64) -> Result<Self::Value, E> {
                Ok(RawField::Number(value as f64))
            }

            fn visit_f64<E>(self, value: f64) -> Result<Self::Value, E> {
                Ok(RawField::Number(value))
            }

            fn visit_unit<E>(self) -> Result<Self::Value, E> {
                Ok(RawField::Null)
            }

            fn visit_none<E>(self) -> Result<Self::Value, E> {
                Ok(RawField::Null)
            }

            fn visit_str<E>(self, _value: &str) -> Result<Self::Value, E> {
                Ok(RawField::Other)
            }

            fn visit_seq<A: SeqAccess<'de>>(self, mut seq: A) -> Result<Self::Value, A::Error> {
                while seq.next_element::<IgnoredAny>()?.is_some() {}
                Ok(RawField::Other)
            }

            fn visit_map<A: MapAccess<'de>>(self, mut map: A) -> Result<Self::Value, A::Error> {
                while map.next_entry::<IgnoredAny, IgnoredAny>()?.is_some() {}
                Ok(RawField::Other)
            }
        }

        deserializer.deserialize_any(RawFieldVisitor)
    }
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Event {
    pub session_id: String,
    pub timestamp: String,
    pub model: Option<String>,
    pub day: String,
    pub project_key: String,
    pub project_label: String,
    pub repo_id: Option<String>,
    pub worktree_id: Option<String>,
    pub input_tokens: f64,
    pub cached_input_tokens: f64,
    pub output_tokens: f64,
    pub reasoning_output_tokens: f64,
    pub total_tokens: f64,
    #[serde(default)]
    pub time_precision: Option<String>,
    #[serde(default)]
    pub(crate) has_inferred_pricing: RawField,
    #[serde(default)]
    pub(crate) long_context_input_tokens: RawField,
    #[serde(default)]
    pub(crate) long_context_cached_input_tokens: RawField,
    #[serde(default)]
    pub(crate) long_context_output_tokens: RawField,
    #[serde(default)]
    pub(crate) estimated_cost_usd: RawField,
    #[serde(default)]
    pub(crate) cache_write_input_tokens: RawField,
}

impl Event {
    pub fn validate(&self) -> Result<(), UsageError> {
        if ![
            self.input_tokens,
            self.cached_input_tokens,
            self.output_tokens,
            self.reasoning_output_tokens,
            self.total_tokens,
        ]
        .into_iter()
        .all(f64::is_finite)
        {
            return Err(UsageError::InvalidEvent(
                "token counts must be finite".into(),
            ));
        }
        if let Some(precision) = &self.time_precision
            && precision != "event"
            && precision != "session"
        {
            return Err(UsageError::InvalidEvent("unknown timePrecision".into()));
        }
        Ok(())
    }
}
