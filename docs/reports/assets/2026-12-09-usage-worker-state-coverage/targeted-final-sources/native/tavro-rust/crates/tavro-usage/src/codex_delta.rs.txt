use crate::codex_json::object;
use serde::{Deserialize, Serialize};
use serde_json::value::RawValue;

#[derive(Debug, Clone, Copy, Default, Deserialize, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct RawUsage {
    pub input_tokens: f64,
    pub cached_input_tokens: f64,
    pub output_tokens: f64,
    pub reasoning_output_tokens: f64,
    pub total_tokens: f64,
}

impl RawUsage {
    pub(crate) fn normalize(value: Option<&&RawValue>) -> Option<Self> {
        let value = value?;
        if !value.get().starts_with(['{', '[']) {
            return None;
        }
        let fields = object(Some(value)).unwrap_or_default();
        let number = |field: Option<&&RawValue>| {
            field
                .and_then(|v| v.get().parse::<f64>().ok())
                .filter(|n| n.is_finite())
                .unwrap_or(0.0)
        };
        let input = number(fields.get("input_tokens"));
        let output = number(fields.get("output_tokens"));
        let total = number(fields.get("total_tokens"));
        let cached = if fields
            .get("cached_input_tokens")
            .is_none_or(|v| v.get() == "null")
        {
            fields.get("cache_read_input_tokens")
        } else {
            fields.get("cached_input_tokens")
        };
        Some(Self {
            input_tokens: input,
            cached_input_tokens: number(cached),
            output_tokens: output,
            reasoning_output_tokens: number(fields.get("reasoning_output_tokens")),
            total_tokens: if total > 0.0 { total } else { input + output },
        })
    }

    fn counters(self) -> [f64; 4] {
        [
            self.input_tokens,
            self.cached_input_tokens,
            self.output_tokens,
            self.reasoning_output_tokens,
        ]
    }

    fn magnitude(self) -> f64 {
        self.counters().iter().sum()
    }

    fn monotonic(self, previous: Self) -> bool {
        self.counters()
            .iter()
            .zip(previous.counters())
            .all(|(a, b)| *a >= b)
    }

    fn combine(self, other: Self, op: impl Fn(f64, f64) -> f64) -> Self {
        Self {
            input_tokens: op(self.input_tokens, other.input_tokens),
            cached_input_tokens: op(self.cached_input_tokens, other.cached_input_tokens),
            output_tokens: op(self.output_tokens, other.output_tokens),
            reasoning_output_tokens: op(
                self.reasoning_output_tokens,
                other.reasoning_output_tokens,
            ),
            total_tokens: op(self.total_tokens, other.total_tokens),
        }
    }

    pub(crate) fn is_zero(self) -> bool {
        self.counters().iter().all(|n| *n == 0.0) && self.total_tokens == 0.0
    }

    pub(crate) fn tuple(self) -> String {
        [
            self.input_tokens,
            self.cached_input_tokens,
            self.output_tokens,
            self.reasoning_output_tokens,
            self.total_tokens,
        ]
        .map(js_number)
        .join(",")
    }
}

// JS uses decimal notation in [1e-6, 1e21) and an explicit '+' for positive exponents.
pub(crate) fn js_number(value: f64) -> String {
    if value == 0.0 {
        return "0".into();
    }
    if !value.is_finite() {
        return value.to_string().replace("inf", "Infinity");
    }
    if (1e-6..1e21).contains(&value.abs()) {
        value.to_string()
    } else {
        let text = format!("{value:e}");
        let (mantissa, exponent) = text.split_once('e').expect("scientific notation");
        let exponent: i32 = exponent.parse().expect("numeric exponent");
        format!("{mantissa}e{exponent:+}")
    }
}

pub(crate) enum Resolution {
    Event {
        delta: RawUsage,
        next: Option<RawUsage>,
    },
    Baseline(RawUsage),
}

pub(crate) fn resolve(
    total: Option<RawUsage>,
    last: Option<RawUsage>,
    previous: Option<RawUsage>,
) -> Option<Resolution> {
    if let (Some(total), Some(previous)) = (total, previous) {
        // totalTokens is deliberately excluded: providers can revise this derived field.
        if total.counters() == previous.counters() {
            return None;
        }
        if !total.monotonic(previous) {
            if let Some(last) = last {
                let (current, prior, increment) =
                    (total.magnitude(), previous.magnitude(), last.magnitude());
                if prior > 0.0
                    && current > 0.0
                    && increment > 0.0
                    && (current * 100.0 >= prior * 98.0 || current + increment * 2.0 >= prior)
                {
                    return None;
                }
            } else {
                return Some(Resolution::Baseline(total));
            }
        }
    }
    let (delta, next) = match (total, last, previous) {
        (Some(total), Some(last), _) => (last, Some(total)),
        (Some(total), None, Some(previous)) => (
            total.combine(previous, |a, b| (a - b).max(0.0)),
            Some(total),
        ),
        (Some(total), None, None) => (total, Some(total)),
        (None, Some(last), Some(previous)) => (last, Some(previous.combine(last, |a, b| a + b))),
        (None, Some(last), None) => (last, None),
        _ => return None,
    };
    Some(Resolution::Event { delta, next })
}
