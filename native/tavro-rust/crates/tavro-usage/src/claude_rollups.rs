//! Port of Tavro's Claude session/daily rollups (Apache-2.0).
use crate::{UsageError, aggregation::create_collator, claude_projection_rows::*};
use std::borrow::Cow;
use std::collections::HashMap;

#[derive(Default)]
pub(crate) struct Rollups {
    pub sessions: Vec<Session>,
    pub daily: Vec<Daily>,
    session_index: HashMap<String, usize>,
    daily_index: HashMap<String, usize>,
    events: HashMap<(usize, String), usize>,
}

fn earlier(a: &str, b: &str) -> bool {
    if a == b {
        return false;
    }
    if a.is_ascii() && b.is_ascii() {
        return a < b;
    }
    a.encode_utf16().cmp(b.encode_utf16()).is_lt()
}

fn add_count(left: u64, right: u64) -> Result<u64, UsageError> {
    left.checked_add(right)
        .filter(|&value| value < (1u64 << 53))
        .ok_or_else(|| invalid("turn count exceeds JavaScript safe integer range"))
}

impl Rollups {
    pub fn seed(sessions: Vec<Session>, daily: Vec<Daily>) -> Result<Self, UsageError> {
        let mut result = Self {
            sessions,
            daily,
            ..Self::default()
        };
        for (index, session) in result.sessions.iter().enumerate() {
            if result
                .session_index
                .insert(session.session_id.clone(), index)
                .is_some()
            {
                return Err(invalid("duplicate seed session"));
            }
            for (event_index, event) in session.usage_events.iter().flatten().enumerate() {
                if let Some(key) = &event.turn.dedupe_key {
                    result
                        .events
                        .entry((index, key.clone()))
                        .or_insert(event_index);
                }
            }
        }
        for (index, row) in result.daily.iter().enumerate() {
            if result.daily_index.insert(row.key(), index).is_some() {
                return Err(invalid("duplicate seed daily bucket"));
            }
        }
        Ok(result)
    }

    pub fn add(
        &mut self,
        event: AttributedTurn,
        retain: bool,
        threshold: Option<f64>,
    ) -> Result<(), UsageError> {
        self.add_daily(&event, threshold)?;
        let tokens = Tokens::from_turn(&event.turn);
        let long = tokens.long(threshold);
        self.add_session(event, retain, tokens, long)
    }

    pub fn add_daily(
        &mut self,
        event: &AttributedTurn,
        threshold: Option<f64>,
    ) -> Result<(), UsageError> {
        let tokens = Tokens::from_turn(&event.turn);
        let daily = Daily {
            day: event.day.clone(),
            model: event.turn.model.clone(),
            project_key: event.project_key.clone(),
            project_label: event.project_label.clone(),
            repo_id: event.repo_id.clone(),
            worktree_id: event.worktree_id.clone(),
            turn_count: 1,
            zero_cache_read_turn_count: u64::from(tokens.cache_read_tokens == 0.0),
            tokens,
            long_context: tokens.long(threshold),
        };
        self.merge_day(daily)
    }

    fn add_session(
        &mut self,
        event: AttributedTurn,
        retain: bool,
        tokens: Tokens,
        long: Option<Tokens>,
    ) -> Result<(), UsageError> {
        let index = *self
            .session_index
            .entry(event.turn.session_id.clone())
            .or_insert_with(|| {
                let index = self.sessions.len();
                self.sessions.push(Session::new(&event));
                index
            });
        let session = &mut self.sessions[index];
        if earlier(&event.turn.timestamp, &session.first_timestamp) {
            session.first_timestamp.clone_from(&event.turn.timestamp);
        }
        if earlier(&session.last_timestamp, &event.turn.timestamp) {
            session.last_timestamp.clone_from(&event.turn.timestamp);
            session.last_cwd.clone_from(&event.turn.cwd);
            session.last_git_branch.clone_from(&event.turn.git_branch);
        }
        if event.turn.model.is_some() {
            session.model.clone_from(&event.turn.model);
        }
        session.turn_count = add_count(session.turn_count, 1)?;
        session.add_tokens(tokens)?;
        Self::merge_location(
            session,
            Location {
                location_key: event.project_key.clone(),
                project_label: event.project_label.clone(),
                repo_id: event.repo_id.clone(),
                worktree_id: event.worktree_id.clone(),
                turn_count: 1,
                tokens,
                long_context: long,
            },
        )?;
        if retain {
            session
                .usage_events
                .get_or_insert_with(Vec::new)
                .push(event);
        }
        Ok(())
    }

    fn merge_location(session: &mut Session, location: Location) -> Result<(), UsageError> {
        Self::merge_location_row(session, Cow::Owned(location))
    }

    fn merge_location_row(
        session: &mut Session,
        location: Cow<'_, Location>,
    ) -> Result<(), UsageError> {
        if let Some(existing) = session
            .location_breakdown
            .iter_mut()
            .find(|v| v.location_key == location.location_key)
        {
            existing.turn_count = add_count(existing.turn_count, location.turn_count)?;
            existing.tokens.add(location.tokens, 1.0)?;
            add_long(&mut existing.long_context, location.long_context, 1.0)?;
        } else {
            add_count(0, location.turn_count)?;
            session.location_breakdown.push(location.into_owned());
        }
        Ok(())
    }

    pub fn merge_day(&mut self, row: Daily) -> Result<(), UsageError> {
        if let Some(&index) = self.daily_index.get(&row.key()) {
            let existing = &mut self.daily[index];
            existing.turn_count = add_count(existing.turn_count, row.turn_count)?;
            existing.zero_cache_read_turn_count = add_count(
                existing.zero_cache_read_turn_count,
                row.zero_cache_read_turn_count,
            )?;
            existing.tokens.add(row.tokens, 1.0)?;
            add_long(&mut existing.long_context, row.long_context, 1.0)?;
        } else {
            add_count(0, row.turn_count)?;
            add_count(0, row.zero_cache_read_turn_count)?;
            self.daily_index.insert(row.key(), self.daily.len());
            self.daily.push(row);
        }
        Ok(())
    }

    pub fn correct(
        &mut self,
        key: &str,
        route: &Route,
        before: Tokens,
        after: Tokens,
        threshold: Option<f64>,
    ) -> Result<(), UsageError> {
        let &index = self
            .session_index
            .get(&route.session_id)
            .ok_or_else(|| invalid("checkpoint session missing"))?;
        let session = &mut self.sessions[index];
        let left = before.array();
        let right = after.array();
        let delta = Tokens::from_array(std::array::from_fn(|i| right[i] - left[i]));
        session.add_tokens(delta)?;
        if let Some(&event_index) = self.events.get(&(index, key.into())) {
            session
                .usage_events
                .as_mut()
                .ok_or_else(|| invalid("checkpoint event missing"))?[event_index]
                .set_tokens(after);
        }
        let location = session
            .location_breakdown
            .iter_mut()
            .find(|v| v.location_key == route.project_key)
            .ok_or_else(|| invalid("checkpoint location missing"))?;
        let &day_index = self
            .daily_index
            .get(&daily_key(
                &route.day,
                route.model.as_deref(),
                &route.project_key,
            ))
            .ok_or_else(|| invalid("checkpoint daily bucket missing"))?;
        let day = &mut self.daily[day_index];
        for (tokens, long) in [
            (&mut location.tokens, &mut location.long_context),
            (&mut day.tokens, &mut day.long_context),
        ] {
            tokens.add(delta, 1.0)?;
            add_long(long, before.long(threshold), -1.0)?;
            add_long(long, after.long(threshold), 1.0)?;
        }
        day.zero_cache_read_turn_count = day
            .zero_cache_read_turn_count
            .checked_add(u64::from(after.cache_read_tokens == 0.0))
            .and_then(|n| n.checked_sub(u64::from(before.cache_read_tokens == 0.0)))
            .ok_or_else(|| invalid("zero-cache turn count underflow"))?;
        Ok(())
    }

    pub fn merge(&mut self, appended: Self) -> Result<(), UsageError> {
        for row in appended.daily {
            self.merge_day(row)?;
        }
        for session in appended.sessions {
            self.merge_session(session)?;
        }
        Ok(())
    }

    pub fn merge_session(&mut self, session: Session) -> Result<(), UsageError> {
        self.merge_session_row(Cow::Owned(session), None)
            .map(|_| ())
    }

    pub fn merge_session_row(
        &mut self,
        session: Cow<'_, Session>,
        known_index: Option<usize>,
    ) -> Result<usize, UsageError> {
        add_count(0, session.turn_count)?;
        for location in &session.location_breakdown {
            add_count(0, location.turn_count)?;
        }
        let Some(index) =
            known_index.or_else(|| self.session_index.get(&session.session_id).copied())
        else {
            let index = self.sessions.len();
            self.session_index.insert(session.session_id.clone(), index);
            self.sessions.push(session.into_owned());
            return Ok(index);
        };
        let existing = &mut self.sessions[index];
        existing.add_tokens(session.tokens())?;
        if earlier(&session.first_timestamp, &existing.first_timestamp) {
            existing
                .first_timestamp
                .clone_from(&session.first_timestamp);
        }
        if earlier(&existing.last_timestamp, &session.last_timestamp) {
            existing.last_timestamp.clone_from(&session.last_timestamp);
            existing.last_cwd.clone_from(&session.last_cwd);
            existing
                .last_git_branch
                .clone_from(&session.last_git_branch);
        }
        if session.model.is_some() {
            existing.model.clone_from(&session.model);
        }
        existing.turn_count = add_count(existing.turn_count, session.turn_count)?;
        match session {
            Cow::Owned(session) => {
                if let Some(events) = session.usage_events {
                    existing
                        .usage_events
                        .get_or_insert_with(Vec::new)
                        .extend(events);
                }
                for location in session.location_breakdown {
                    Self::merge_location_row(existing, Cow::Owned(location))?;
                }
            }
            Cow::Borrowed(session) => {
                if let Some(events) = &session.usage_events {
                    existing
                        .usage_events
                        .get_or_insert_with(Vec::new)
                        .extend(events.iter().cloned());
                }
                for location in &session.location_breakdown {
                    Self::merge_location_row(existing, Cow::Borrowed(location))?;
                }
            }
        }
        Ok(index)
    }

    pub fn restore_order(&mut self, order: &[Encounter]) -> Result<(), UsageError> {
        let mut rows: Vec<_> = std::mem::take(&mut self.sessions)
            .into_iter()
            .map(Some)
            .collect();
        for entry in order {
            let index = *self
                .session_index
                .get(&entry.session_id)
                .ok_or_else(|| invalid("encounter session missing"))?;
            let mut session = rows[index]
                .take()
                .ok_or_else(|| invalid("duplicate encounter session"))?;
            let locations: HashMap<_, _> = entry
                .project_keys
                .iter()
                .enumerate()
                .map(|(i, k)| (k.as_str(), i))
                .collect();
            if locations.len() != session.location_breakdown.len()
                || session
                    .location_breakdown
                    .iter()
                    .any(|v| !locations.contains_key(v.location_key.as_str()))
            {
                return Err(invalid("encounter locations do not match session"));
            }
            session
                .location_breakdown
                .sort_by_key(|v| locations[v.location_key.as_str()]);
            self.sessions.push(session);
        }
        if rows.iter().any(Option::is_some) {
            return Err(invalid("encounter session missing"));
        }
        Ok(())
    }

    pub fn sort(&mut self, locale: &str) -> Result<(), UsageError> {
        let collator = create_collator(locale)?;
        for session in &mut self.sessions {
            session.finish();
        }
        self.sessions
            .sort_by(|a, b| collator.compare(&b.last_timestamp, &a.last_timestamp));
        self.daily.sort_by(|a, b| {
            if a.day == b.day {
                collator.compare(&a.project_label, &b.project_label)
            } else {
                collator.compare(&a.day, &b.day)
            }
        });
        Ok(())
    }
}
