use crate::{UsageError, claude_record::ClaudeTurn};
use serde::{Deserialize, Serialize, Serializer, ser::SerializeSeq};

#[derive(Debug, Default, Clone, Copy, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Tokens {
    pub input_tokens: f64,
    pub output_tokens: f64,
    pub cache_read_tokens: f64,
    pub cache_write_tokens: f64,
    pub cache_write_1h_tokens: f64,
}

impl Tokens {
    pub fn from_turn(turn: &ClaudeTurn) -> Self {
        Self::from_array([
            turn.input_tokens,
            turn.output_tokens,
            turn.cache_read_tokens,
            turn.cache_write_tokens,
            turn.cache_write_1h_tokens,
        ])
    }

    pub fn from_array(v: [f64; 5]) -> Self {
        Self {
            input_tokens: v[0],
            output_tokens: v[1],
            cache_read_tokens: v[2],
            cache_write_tokens: v[3],
            cache_write_1h_tokens: v[4],
        }
    }

    pub fn array(self) -> [f64; 5] {
        [
            self.input_tokens,
            self.output_tokens,
            self.cache_read_tokens,
            self.cache_write_tokens,
            self.cache_write_1h_tokens,
        ]
    }

    pub fn add(&mut self, other: Self, sign: f64) -> Result<(), UsageError> {
        let left = self.array();
        let right = other.array();
        let next = std::array::from_fn(|i| left[i] + sign * right[i]);
        if next.iter().any(|v| !v.is_finite()) {
            return Err(invalid("token aggregate overflow"));
        }
        *self = Self::from_array(next);
        Ok(())
    }

    pub fn long(self, threshold: Option<f64>) -> Option<Self> {
        threshold
            .filter(|&t| self.input_tokens + self.cache_read_tokens + self.cache_write_tokens > t)
            .map(|_| self)
    }
}

pub(crate) fn add_long(
    target: &mut Option<Tokens>,
    share: Option<Tokens>,
    sign: f64,
) -> Result<(), UsageError> {
    if let Some(share) = share {
        let mut next = target.unwrap_or_default();
        next.add(share, sign)?;
        *target = next.array().iter().any(|&v| v != 0.0).then_some(next);
    }
    Ok(())
}

pub(crate) fn invalid(message: &str) -> UsageError {
    UsageError::InvalidEvent(format!("Claude projection: {message}"))
}

#[derive(Debug, Default, Clone, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Location {
    pub location_key: String,
    pub project_label: String,
    pub repo_id: Option<String>,
    pub worktree_id: Option<String>,
    pub turn_count: u64,
    #[serde(flatten)]
    pub tokens: Tokens,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub long_context: Option<Tokens>,
}

#[derive(Debug, Clone, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Daily {
    pub day: String,
    pub model: Option<String>,
    pub project_key: String,
    pub project_label: String,
    pub repo_id: Option<String>,
    pub worktree_id: Option<String>,
    pub turn_count: u64,
    pub zero_cache_read_turn_count: u64,
    #[serde(flatten)]
    pub tokens: Tokens,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub long_context: Option<Tokens>,
}

pub(crate) fn daily_key(day: &str, model: Option<&str>, project: &str) -> String {
    format!("{day}::{}::{project}", model.unwrap_or("unknown"))
}

impl Daily {
    pub fn key(&self) -> String {
        daily_key(&self.day, self.model.as_deref(), &self.project_key)
    }
}

#[derive(Debug, Clone, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct AttributedTurn {
    #[serde(flatten)]
    pub turn: ClaudeTurn,
    pub day: String,
    pub project_key: String,
    pub project_label: String,
    pub repo_id: Option<String>,
    pub worktree_id: Option<String>,
}

impl AttributedTurn {
    pub fn set_tokens(&mut self, tokens: Tokens) {
        self.turn.input_tokens = tokens.input_tokens;
        self.turn.output_tokens = tokens.output_tokens;
        self.turn.cache_read_tokens = tokens.cache_read_tokens;
        self.turn.cache_write_tokens = tokens.cache_write_tokens;
        self.turn.cache_write_1h_tokens = tokens.cache_write_1h_tokens;
    }
}

#[derive(Debug, Default, Clone, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Session {
    pub session_id: String,
    pub first_timestamp: String,
    pub last_timestamp: String,
    pub model: Option<String>,
    pub last_cwd: Option<String>,
    pub last_git_branch: Option<String>,
    pub primary_worktree_id: Option<String>,
    pub primary_repo_id: Option<String>,
    pub turn_count: u64,
    pub total_input_tokens: f64,
    pub total_output_tokens: f64,
    pub total_cache_read_tokens: f64,
    pub total_cache_write_tokens: f64,
    pub total_cache_write_1h_tokens: f64,
    pub location_breakdown: Vec<Location>,
    #[serde(skip_serializing_if = "Option::is_none")]
    #[serde(serialize_with = "compact_events")]
    pub usage_events: Option<Vec<AttributedTurn>>,
}

fn compact_events<S: Serializer>(
    events: &Option<Vec<AttributedTurn>>,
    serializer: S,
) -> Result<S::Ok, S::Error> {
    let Some(events) = events else {
        return serializer.serialize_none();
    };
    let mut rows = serializer.serialize_seq(Some(events.len()))?;
    for event in events {
        let turn = &event.turn;
        rows.serialize_element(&(
            &turn.timestamp,
            &turn.model,
            &turn.cwd,
            &turn.git_branch,
            &turn.dedupe_key,
            turn.input_tokens,
            turn.output_tokens,
            turn.cache_read_tokens,
            turn.cache_write_tokens,
            turn.cache_write_1h_tokens,
            &event.day,
            &event.project_key,
            &event.project_label,
            &event.repo_id,
            &event.worktree_id,
        ))?;
    }
    rows.end()
}

impl Session {
    pub fn new(event: &AttributedTurn) -> Self {
        let turn = &event.turn;
        Self {
            session_id: turn.session_id.clone(),
            first_timestamp: turn.timestamp.clone(),
            last_timestamp: turn.timestamp.clone(),
            model: turn.model.clone(),
            last_cwd: turn.cwd.clone(),
            last_git_branch: turn.git_branch.clone(),
            primary_worktree_id: event.worktree_id.clone(),
            primary_repo_id: event.repo_id.clone(),
            turn_count: 0,
            total_input_tokens: 0.0,
            total_output_tokens: 0.0,
            total_cache_read_tokens: 0.0,
            total_cache_write_tokens: 0.0,
            total_cache_write_1h_tokens: 0.0,
            location_breakdown: Vec::new(),
            usage_events: None,
        }
    }

    pub fn tokens(&self) -> Tokens {
        Tokens::from_array([
            self.total_input_tokens,
            self.total_output_tokens,
            self.total_cache_read_tokens,
            self.total_cache_write_tokens,
            self.total_cache_write_1h_tokens,
        ])
    }

    pub fn add_tokens(&mut self, tokens: Tokens) -> Result<(), UsageError> {
        let mut next = self.tokens();
        next.add(tokens, 1.0)?;
        self.total_input_tokens = next.input_tokens;
        self.total_output_tokens = next.output_tokens;
        self.total_cache_read_tokens = next.cache_read_tokens;
        self.total_cache_write_tokens = next.cache_write_tokens;
        self.total_cache_write_1h_tokens = next.cache_write_1h_tokens;
        Ok(())
    }

    pub fn finish(&mut self) {
        self.location_breakdown.sort_by(|a, b| {
            (b.tokens.input_tokens + b.tokens.output_tokens)
                .partial_cmp(&(a.tokens.input_tokens + a.tokens.output_tokens))
                .unwrap_or(std::cmp::Ordering::Equal)
        });
        if let Some(first) = self.location_breakdown.first() {
            self.primary_repo_id.clone_from(&first.repo_id);
            self.primary_worktree_id.clone_from(&first.worktree_id);
        }
    }
}

#[derive(Debug, Clone, Deserialize, Serialize, PartialEq, Eq, Hash)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Route {
    pub session_id: String,
    pub day: String,
    pub model: Option<String>,
    pub project_key: String,
}

#[derive(Debug, Clone, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Encounter {
    pub session_id: String,
    pub project_keys: Vec<String>,
}

#[derive(Debug, Clone, Deserialize, Serialize)]
pub(crate) struct Maxima(
    pub f64,
    pub f64,
    pub f64,
    pub f64,
    pub f64,
    pub Option<usize>,
);

impl Maxima {
    pub fn tokens(&self) -> Tokens {
        Tokens::from_array([self.0, self.1, self.2, self.3, self.4])
    }
    pub fn new(tokens: Tokens, route: Option<usize>) -> Self {
        let v = tokens.array();
        Self(v[0], v[1], v[2], v[3], v[4], route)
    }
}
