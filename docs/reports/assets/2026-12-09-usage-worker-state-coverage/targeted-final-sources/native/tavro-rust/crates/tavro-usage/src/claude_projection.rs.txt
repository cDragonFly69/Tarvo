//! Port of Tavro's Claude file projection and token checkpoint rules (Apache-2.0).
use crate::{
    UsageError, claude_projection_rows::*, claude_record::ClaudeTurn, claude_rollups::Rollups,
};
use serde::{Deserialize, Serialize};
use std::collections::HashMap;

type HostLocation = (
    Option<String>,
    String,
    String,
    Option<String>,
    Option<String>,
);

#[derive(Default, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ClaudeProjection {
    pub(crate) sessions: Vec<Session>,
    pub(crate) daily_aggregates: Vec<Daily>,
    pub(crate) owned_dedupe_keys: Vec<String>,
    pub(crate) has_deferred_claims: bool,
    pub(crate) owned_token_maxima: Vec<Maxima>,
    pub(crate) projections: Vec<Route>,
    pub(crate) encounter_order: Vec<Encounter>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(crate) struct HostProjection {
    pub previous: Option<ClaudeProjection>,
    pub claimed: Vec<bool>,
    pub timestamps: Vec<(String, Option<String>, bool)>,
    pub locations: Vec<HostLocation>,
    pub thresholds: Vec<(Option<String>, Option<f64>)>,
}

struct Checkpoint {
    keys: Vec<String>,
    maxima: Vec<Maxima>,
    routes: Vec<Route>,
    index: HashMap<String, usize>,
    route_index: HashMap<Route, usize>,
}

impl Checkpoint {
    fn new(keys: Vec<String>, maxima: Vec<Maxima>, routes: Vec<Route>) -> Result<Self, UsageError> {
        if keys.len() != maxima.len()
            || maxima
                .iter()
                .any(|v| v.5.is_some_and(|i| i >= routes.len()))
        {
            return Err(invalid("checkpoint key or route missing"));
        }
        let index: HashMap<_, _> = keys
            .iter()
            .enumerate()
            .map(|(i, k)| (k.clone(), i))
            .collect();
        let route_index: HashMap<_, _> = routes
            .iter()
            .enumerate()
            .map(|(i, k)| (k.clone(), i))
            .collect();
        if index.len() != keys.len() || route_index.len() != routes.len() {
            return Err(invalid("duplicate checkpoint key or route"));
        }
        Ok(Self {
            keys,
            maxima,
            routes,
            index,
            route_index,
        })
    }

    fn increase(&mut self, key: &str, tokens: Tokens) -> Option<(Tokens, Tokens, Option<&Route>)> {
        let &index = self.index.get(key)?;
        let row = &mut self.maxima[index];
        let before = row.tokens();
        let left = before.array();
        let right = tokens.array();
        let next = std::array::from_fn(|i| left[i].max(right[i]));
        if next == left {
            return None;
        }
        let after = Tokens::from_array(next);
        *row = Maxima::new(after, row.5);
        Some((before, after, row.5.map(|i| &self.routes[i])))
    }

    fn append(&mut self, key: String, tokens: Tokens, route: Option<Route>) {
        let route = route.map(|route| {
            *self.route_index.entry(route.clone()).or_insert_with(|| {
                let index = self.routes.len();
                self.routes.push(route);
                index
            })
        });
        self.index.insert(key.clone(), self.keys.len());
        self.keys.push(key);
        self.maxima.push(Maxima::new(tokens, route));
    }
}

pub(crate) fn project(
    turns: Vec<ClaudeTurn>,
    host: HostProjection,
    locale: &str,
) -> Result<ClaudeProjection, UsageError> {
    let HostProjection {
        previous,
        claimed,
        timestamps,
        locations,
        thresholds,
    } = host;
    if claimed.len() != turns.iter().filter(|v| v.dedupe_key.is_some()).count() {
        return Err(invalid("claim count does not match parsed keys"));
    }
    let mut dates = HashMap::new();
    for (timestamp, day, retained) in timestamps {
        if dates.insert(timestamp, (day, retained)).is_some() {
            return Err(invalid("duplicate timestamp attribution"));
        }
    }
    let mut paths = HashMap::new();
    for (cwd, key, label, repo, worktree) in locations {
        if paths.insert(cwd, (key, label, repo, worktree)).is_some() {
            return Err(invalid("duplicate path attribution"));
        }
    }
    let mut models = HashMap::new();
    for (model, threshold) in thresholds {
        if threshold.is_some_and(|n| !n.is_finite() || n < 0.0)
            || models.insert(model, threshold).is_some()
        {
            return Err(invalid("invalid or duplicate model threshold"));
        }
    }
    let seed = previous.unwrap_or_default();
    let mut totals = Rollups::seed(seed.sessions, seed.daily_aggregates)?;
    let mut owned = Checkpoint::new(
        seed.owned_dedupe_keys,
        seed.owned_token_maxima,
        seed.projections,
    )?;
    let mut order = seed.encounter_order;
    let mut order_index: HashMap<_, _> = order
        .iter()
        .enumerate()
        .map(|(i, v)| (v.session_id.clone(), i))
        .collect();
    let mut has_deferred_claims = seed.has_deferred_claims;
    let mut new_turns = Vec::new();
    let mut claims = claimed.into_iter();
    for turn in turns {
        if let Some(key) = &turn.dedupe_key {
            if !claims.next().ok_or_else(|| invalid("missing claim"))? {
                has_deferred_claims = true;
                continue;
            }
            if owned.index.contains_key(key) {
                if let Some((before, after, Some(route))) =
                    owned.increase(key, Tokens::from_turn(&turn))
                {
                    let threshold = *models
                        .get(&route.model)
                        .ok_or_else(|| invalid("missing correction model threshold"))?;
                    totals.correct(key, route, before, after, threshold)?;
                }
                continue;
            }
        }
        new_turns.push(turn);
    }
    let mut appended = Rollups::default();
    for turn in new_turns {
        let (day, retain) = dates
            .get(&turn.timestamp)
            .ok_or_else(|| invalid("missing timestamp attribution"))?;
        let tokens = Tokens::from_turn(&turn);
        let Some(day) = day else {
            if let Some(key) = turn.dedupe_key {
                owned.append(key, tokens, None);
            }
            continue;
        };
        let (key, label, repo, worktree) = paths
            .get(&turn.cwd)
            .ok_or_else(|| invalid("missing path attribution"))?;
        let threshold = *models
            .get(&turn.model)
            .ok_or_else(|| invalid("missing model threshold"))?;
        if let Some(dedupe) = &turn.dedupe_key {
            owned.append(
                dedupe.clone(),
                tokens,
                Some(Route {
                    session_id: turn.session_id.clone(),
                    day: day.clone(),
                    model: turn.model.clone(),
                    project_key: key.clone(),
                }),
            );
        }
        let order_index = *order_index
            .entry(turn.session_id.clone())
            .or_insert_with(|| {
                let index = order.len();
                order.push(Encounter {
                    session_id: turn.session_id.clone(),
                    project_keys: Vec::new(),
                });
                index
            });
        if !order[order_index].project_keys.contains(key) {
            order[order_index].project_keys.push(key.clone());
        }
        appended.add(
            AttributedTurn {
                turn,
                day: day.clone(),
                project_key: key.clone(),
                project_label: label.clone(),
                repo_id: repo.clone(),
                worktree_id: worktree.clone(),
            },
            *retain,
            threshold,
        )?;
    }
    // Match the previous two-stage floating-point sum and stable insertion order.
    appended.sort(locale)?;
    totals.merge(appended)?;
    totals.restore_order(&order)?;
    totals.sort(locale)?;
    Ok(ClaudeProjection {
        sessions: totals.sessions,
        daily_aggregates: totals.daily,
        owned_dedupe_keys: owned.keys,
        has_deferred_claims,
        owned_token_maxima: owned.maxima,
        projections: owned.routes,
        encounter_order: order,
    })
}
