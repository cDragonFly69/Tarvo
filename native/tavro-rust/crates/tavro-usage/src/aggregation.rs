use crate::{Event, Provider, UsageError, event::RETENTION_MS, metric::Metric};
use icu_collator::{Collator, CollatorBorrowed};
use serde::{
    Deserialize, Serialize, Serializer,
    ser::{SerializeMap, SerializeSeq},
};
use std::{
    cell::RefCell, cmp::Ordering, collections::HashMap, hash::Hash, num::NonZeroU32, ops::Deref,
    rc::Rc, sync::Arc,
};

#[derive(Debug, Clone, Copy, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum Projection {
    Retained,
    Sessions,
    Daily,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
struct StrId(NonZeroU32);

#[derive(Debug, Default)]
struct StringInterner {
    strings: Vec<Arc<str>>,
    lookup: HashMap<Arc<str>, StrId>,
}

impl StringInterner {
    fn intern(&mut self, value: &str) -> StrId {
        if let Some(&id) = self.lookup.get(value) {
            return id;
        }
        let id = StrId(
            NonZeroU32::new((self.strings.len() + 1) as u32)
                .expect("interner exceeded u32::MAX unique strings"),
        );
        let shared: Arc<str> = Arc::from(value);
        self.strings.push(Arc::clone(&shared));
        self.lookup.insert(shared, id);
        id
    }

    fn intern_opt(&mut self, value: Option<&str>) -> Option<StrId> {
        value.map(|text| self.intern(text))
    }

    fn get(&self, id: StrId) -> &str {
        &self.strings[id.0.get() as usize - 1]
    }

    fn get_opt(&self, id: Option<StrId>) -> Option<&str> {
        id.map(|id| self.get(id))
    }
}

#[derive(Debug, Default, Clone, Copy)]
struct Totals {
    count: u64,
    input: f64,
    cached: f64,
    output: f64,
    reasoning: f64,
    total: f64,
}

impl Totals {
    fn add(&mut self, event: &Event) {
        self.count += 1;
        self.input += event.input_tokens;
        self.cached += event.cached_input_tokens;
        self.output += event.output_tokens;
        self.reasoning += event.reasoning_output_tokens;
        self.total += event.total_tokens;
    }

    fn fold(&mut self, other: Self) {
        self.count += other.count;
        self.input += other.input;
        self.cached += other.cached;
        self.output += other.output;
        self.reasoning += other.reasoning;
        self.total += other.total;
    }

    fn serialize_fields<M: SerializeMap>(self, map: &mut M, session: bool) -> Result<(), M::Error> {
        map.serialize_entry("eventCount", &self.count)?;
        if session {
            map.serialize_entry("totalInputTokens", &self.input)?;
            map.serialize_entry("totalCachedInputTokens", &self.cached)?;
            map.serialize_entry("totalOutputTokens", &self.output)?;
            map.serialize_entry("totalReasoningOutputTokens", &self.reasoning)?;
        } else {
            map.serialize_entry("inputTokens", &self.input)?;
            map.serialize_entry("cachedInputTokens", &self.cached)?;
            map.serialize_entry("outputTokens", &self.output)?;
            map.serialize_entry("reasoningOutputTokens", &self.reasoning)?;
        }
        map.serialize_entry("totalTokens", &self.total)
    }
}

const SMALL_MAP_PROMOTE_THRESHOLD: usize = 16;

#[derive(Debug)]
struct SmallBuckets<K, B> {
    rows: Vec<B>,
    by_key: Option<HashMap<K, usize>>,
}

impl<K: Copy + Eq + Hash, B> SmallBuckets<K, B> {
    fn new() -> Self {
        Self {
            rows: Vec::new(),
            by_key: None,
        }
    }

    fn find_or_insert(
        &mut self,
        key: K,
        row_key: impl Fn(&B) -> K,
        create: impl FnOnce() -> B,
        update: impl FnOnce(&mut B),
    ) -> usize {
        if let Some(map) = &self.by_key {
            if let Some(&index) = map.get(&key) {
                update(&mut self.rows[index]);
                return index;
            }
        } else if let Some(index) = self.rows.iter().position(|row| row_key(row) == key) {
            update(&mut self.rows[index]);
            return index;
        }
        let index = self.rows.len();
        self.rows.push(create());
        if let Some(map) = &mut self.by_key {
            map.insert(key, index);
        } else if self.rows.len() > SMALL_MAP_PROMOTE_THRESHOLD {
            let mut map = HashMap::with_capacity(self.rows.len() * 2);
            for (idx, row) in self.rows.iter().enumerate() {
                map.insert(row_key(row), idx);
            }
            self.by_key = Some(map);
        }
        index
    }
}

#[derive(Debug)]
struct LocationBucket {
    location_key: StrId,
    project_label: StrId,
    repo_id: Option<StrId>,
    worktree_id: Option<StrId>,
    totals: Totals,
    metric: Metric,
}

#[derive(Debug)]
struct ModelBucket {
    model_key: StrId,
    model_label: StrId,
    totals: Totals,
    metric: Metric,
}

#[derive(Debug)]
struct LocationModelBucket {
    key: (u32, u32),
    location_key: StrId,
    repo_id: Option<StrId>,
    worktree_id: Option<StrId>,
    model_key: StrId,
    model_label: StrId,
    totals: Totals,
    metric: Metric,
}

#[derive(Debug)]
struct DailyBucket {
    day: StrId,
    model: Option<StrId>,
    project_key: StrId,
    project_label: StrId,
    repo_id: Option<StrId>,
    worktree_id: Option<StrId>,
    totals: Totals,
    metric: Metric,
}

#[derive(Debug)]
struct RetainedEvent {
    timestamp: StrId,
    model: Option<StrId>,
    day: StrId,
    project_key: StrId,
    project_label: StrId,
    repo_id: Option<StrId>,
    worktree_id: Option<StrId>,
    input_tokens: f64,
    cached_input_tokens: f64,
    output_tokens: f64,
    reasoning_output_tokens: f64,
    total_tokens: f64,
    metric: Metric,
}

#[derive(Debug)]
struct Session {
    id: StrId,
    first_timestamp: StrId,
    last_timestamp: StrId,
    hourly_unavailable: bool,
    hourly_reconciled: bool,
    totals: Totals,
    metric: Metric,
    locations: SmallBuckets<StrId, LocationBucket>,
    models: SmallBuckets<StrId, ModelBucket>,
    location_models: SmallBuckets<(u32, u32), LocationModelBucket>,
    retained: Vec<RetainedEvent>,
}

impl Session {
    fn new(id: StrId, timestamp: StrId, provider: Provider) -> Self {
        Self {
            id,
            first_timestamp: timestamp,
            last_timestamp: timestamp,
            hourly_unavailable: false,
            hourly_reconciled: false,
            totals: Totals::default(),
            metric: provider.empty(),
            locations: SmallBuckets::new(),
            models: SmallBuckets::new(),
            location_models: SmallBuckets::new(),
            retained: Vec::new(),
        }
    }

    fn finish(&mut self) {
        self.locations
            .rows
            .sort_by(|left, right| right.totals.total.total_cmp(&left.totals.total));
        self.models
            .rows
            .sort_by(|left, right| right.totals.total.total_cmp(&left.totals.total));
    }
}

#[derive(Debug)]
pub struct Aggregation {
    interner: StringInterner,
    sessions: Vec<Session>,
    daily_aggregates: Vec<DailyBucket>,
}

struct WithInterner<'a, T> {
    interner: &'a StringInterner,
    value: &'a T,
}

struct RetainedView<'a> {
    interner: &'a StringInterner,
    session_id: &'a str,
    event: &'a RetainedEvent,
}

struct SeqView<'a, T> {
    interner: &'a StringInterner,
    items: &'a [T],
}

struct RetainedSeqView<'a> {
    interner: &'a StringInterner,
    session_id: &'a str,
    items: &'a [RetainedEvent],
}

impl Serialize for WithInterner<'_, LocationBucket> {
    fn serialize<S: Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        let bucket = self.value;
        let mut map = serializer.serialize_map(Some(10 + bucket.metric.field_count()))?;
        map.serialize_entry("locationKey", self.interner.get(bucket.location_key))?;
        map.serialize_entry("projectLabel", self.interner.get(bucket.project_label))?;
        map.serialize_entry("repoId", &self.interner.get_opt(bucket.repo_id))?;
        map.serialize_entry("worktreeId", &self.interner.get_opt(bucket.worktree_id))?;
        bucket.totals.serialize_fields(&mut map, false)?;
        bucket.metric.serialize_fields(&mut map)?;
        map.end()
    }
}

impl Serialize for WithInterner<'_, ModelBucket> {
    fn serialize<S: Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        let bucket = self.value;
        let mut map = serializer.serialize_map(Some(8 + bucket.metric.field_count()))?;
        map.serialize_entry("modelKey", self.interner.get(bucket.model_key))?;
        map.serialize_entry("modelLabel", self.interner.get(bucket.model_label))?;
        bucket.totals.serialize_fields(&mut map, false)?;
        bucket.metric.serialize_fields(&mut map)?;
        map.end()
    }
}

impl Serialize for WithInterner<'_, LocationModelBucket> {
    fn serialize<S: Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        let bucket = self.value;
        let mut map = serializer.serialize_map(Some(11 + bucket.metric.field_count()))?;
        map.serialize_entry("locationKey", self.interner.get(bucket.location_key))?;
        map.serialize_entry("repoId", &self.interner.get_opt(bucket.repo_id))?;
        map.serialize_entry("worktreeId", &self.interner.get_opt(bucket.worktree_id))?;
        map.serialize_entry("modelKey", self.interner.get(bucket.model_key))?;
        map.serialize_entry("modelLabel", self.interner.get(bucket.model_label))?;
        bucket.totals.serialize_fields(&mut map, false)?;
        bucket.metric.serialize_fields(&mut map)?;
        map.end()
    }
}

impl Serialize for WithInterner<'_, DailyBucket> {
    fn serialize<S: Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        let bucket = self.value;
        let mut map = serializer.serialize_map(Some(12 + bucket.metric.field_count()))?;
        map.serialize_entry("day", self.interner.get(bucket.day))?;
        map.serialize_entry("model", &self.interner.get_opt(bucket.model))?;
        map.serialize_entry("projectKey", self.interner.get(bucket.project_key))?;
        map.serialize_entry("projectLabel", self.interner.get(bucket.project_label))?;
        map.serialize_entry("repoId", &self.interner.get_opt(bucket.repo_id))?;
        map.serialize_entry("worktreeId", &self.interner.get_opt(bucket.worktree_id))?;
        bucket.totals.serialize_fields(&mut map, false)?;
        bucket.metric.serialize_fields(&mut map)?;
        map.end()
    }
}

impl Serialize for RetainedView<'_> {
    fn serialize<S: Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        let event = self.event;
        let mut map = serializer.serialize_map(Some(13 + event.metric.field_count()))?;
        map.serialize_entry("sessionId", self.session_id)?;
        map.serialize_entry("timestamp", self.interner.get(event.timestamp))?;
        map.serialize_entry("model", &self.interner.get_opt(event.model))?;
        map.serialize_entry("day", self.interner.get(event.day))?;
        map.serialize_entry("projectKey", self.interner.get(event.project_key))?;
        map.serialize_entry("projectLabel", self.interner.get(event.project_label))?;
        map.serialize_entry("repoId", &self.interner.get_opt(event.repo_id))?;
        map.serialize_entry("worktreeId", &self.interner.get_opt(event.worktree_id))?;
        map.serialize_entry("inputTokens", &event.input_tokens)?;
        map.serialize_entry("cachedInputTokens", &event.cached_input_tokens)?;
        map.serialize_entry("outputTokens", &event.output_tokens)?;
        map.serialize_entry("reasoningOutputTokens", &event.reasoning_output_tokens)?;
        map.serialize_entry("totalTokens", &event.total_tokens)?;
        event.metric.serialize_fields(&mut map)?;
        map.end()
    }
}

impl<T> Serialize for SeqView<'_, T>
where
    for<'a> WithInterner<'a, T>: Serialize,
{
    fn serialize<S: Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        let mut seq = serializer.serialize_seq(Some(self.items.len()))?;
        for item in self.items {
            seq.serialize_element(&WithInterner {
                interner: self.interner,
                value: item,
            })?;
        }
        seq.end()
    }
}

impl Serialize for RetainedSeqView<'_> {
    fn serialize<S: Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        let mut seq = serializer.serialize_seq(Some(self.items.len()))?;
        for event in self.items {
            seq.serialize_element(&RetainedView {
                interner: self.interner,
                session_id: self.session_id,
                event,
            })?;
        }
        seq.end()
    }
}

impl Serialize for WithInterner<'_, Session> {
    fn serialize<S: Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        let session = self.value;
        let location = &session.locations.rows[0];
        let model = &session.models.rows[0];
        let session_id = self.interner.get(session.id);
        let extra = usize::from(session.hourly_unavailable || session.hourly_reconciled)
            + usize::from(!session.retained.is_empty() || session.hourly_reconciled);
        let mut map = serializer.serialize_map(Some(18 + session.metric.field_count() + extra))?;
        map.serialize_entry("sessionId", session_id)?;
        map.serialize_entry("firstTimestamp", self.interner.get(session.first_timestamp))?;
        map.serialize_entry("lastTimestamp", self.interner.get(session.last_timestamp))?;
        if session.hourly_unavailable || session.hourly_reconciled {
            map.serialize_entry("hourlyUnavailable", &session.hourly_unavailable)?;
        }
        session.totals.serialize_fields(&mut map, true)?;
        session.metric.serialize_fields(&mut map)?;
        let primary_project_label = if session.locations.rows.len() <= 1 {
            self.interner.get(location.project_label)
        } else {
            "Multiple locations"
        };
        map.serialize_entry("primaryProjectLabel", primary_project_label)?;
        map.serialize_entry("hasMixedLocations", &(session.locations.rows.len() > 1))?;
        map.serialize_entry(
            "primaryWorktreeId",
            &self.interner.get_opt(location.worktree_id),
        )?;
        map.serialize_entry("primaryRepoId", &self.interner.get_opt(location.repo_id))?;
        let primary_model = if session.models.rows.len() <= 1 {
            self.interner.get(model.model_label)
        } else {
            "Mixed models"
        };
        map.serialize_entry("primaryModel", primary_model)?;
        map.serialize_entry("hasMixedModels", &(session.models.rows.len() > 1))?;
        map.serialize_entry(
            "locationBreakdown",
            &SeqView {
                interner: self.interner,
                items: &session.locations.rows,
            },
        )?;
        map.serialize_entry(
            "modelBreakdown",
            &SeqView {
                interner: self.interner,
                items: &session.models.rows,
            },
        )?;
        map.serialize_entry(
            "locationModelBreakdown",
            &SeqView {
                interner: self.interner,
                items: &session.location_models.rows,
            },
        )?;
        if !session.retained.is_empty() || session.hourly_reconciled {
            map.serialize_entry(
                "usageEvents",
                &RetainedSeqView {
                    interner: self.interner,
                    session_id,
                    items: &session.retained,
                },
            )?;
        }
        map.end()
    }
}

impl Serialize for Aggregation {
    fn serialize<S: Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        let mut map = serializer.serialize_map(Some(2))?;
        map.serialize_entry(
            "sessions",
            &SeqView {
                interner: &self.interner,
                items: &self.sessions,
            },
        )?;
        map.serialize_entry(
            "dailyAggregates",
            &SeqView {
                interner: &self.interner,
                items: &self.daily_aggregates,
            },
        )?;
        map.end()
    }
}

/// The host supplies its locale to match JavaScript's localeCompare ordering.
pub fn aggregate(
    events: impl IntoIterator<Item = Result<Event, UsageError>>,
    provider: Provider,
    projection: Projection,
    now_ms: i64,
    locale: &str,
) -> Result<Aggregation, UsageError> {
    let mut accumulator = Accumulator::new(provider, projection, now_ms, locale)?;
    for event in events {
        accumulator.add::<false>(event?)?;
    }
    Ok(accumulator.finish())
}

pub(crate) struct Accumulator {
    provider: Provider,
    projection: Projection,
    collator: CollatorHandle,
    interner: StringInterner,
    unknown_model_key: StrId,
    unknown_model_label: StrId,
    retention_cutoff_ms: i64,
    sessions: Vec<Session>,
    session_index: HashMap<StrId, usize>,
    daily: Vec<DailyBucket>,
    daily_index: HashMap<(StrId, StrId, StrId), usize>,
    additional_daily: Vec<DailyBucket>,
    additional_daily_index: HashMap<(StrId, StrId, StrId), usize>,
    message_coverage: HashMap<StrId, (Totals, Metric)>,
    cached_ts_id: Option<StrId>,
    cached_ts_retained: bool,
}

impl Accumulator {
    pub(crate) fn new(
        provider: Provider,
        projection: Projection,
        now_ms: i64,
        locale: &str,
    ) -> Result<Self, UsageError> {
        let mut interner = StringInterner::default();
        let unknown_model_key = interner.intern("unknown");
        let unknown_model_label = interner.intern("Unknown model");
        Ok(Self {
            provider,
            projection,
            interner,
            unknown_model_key,
            unknown_model_label,
            collator: create_collator(locale)?,
            retention_cutoff_ms: now_ms.saturating_sub(RETENTION_MS),
            sessions: Vec::new(),
            session_index: HashMap::new(),
            daily: Vec::new(),
            daily_index: HashMap::new(),
            additional_daily: Vec::new(),
            additional_daily_index: HashMap::new(),
            message_coverage: HashMap::new(),
            cached_ts_id: None,
            cached_ts_retained: false,
        })
    }

    pub(crate) fn has_sessions(&self) -> bool {
        !self.sessions.is_empty()
    }

    pub(crate) fn reconcile_hourly_messages(&mut self) {
        for session in &mut self.sessions {
            session.hourly_reconciled = session.hourly_unavailable;
        }
    }

    #[inline(always)]
    pub(crate) fn add<const MESSAGES: bool>(&mut self, event: Event) -> Result<(), UsageError> {
        let Self {
            provider,
            projection,
            interner,
            unknown_model_key,
            unknown_model_label,
            retention_cutoff_ms,
            sessions,
            session_index,
            daily,
            daily_index,
            additional_daily,
            additional_daily_index,
            message_coverage,
            cached_ts_id,
            cached_ts_retained,
            ..
        } = self;
        event.validate()?;
        let metric = provider.metric(&event)?;

        let day_id = interner.intern(&event.day);
        let project_key_id = interner.intern(&event.project_key);
        let (model_opt_id, model_key_id, model_label_id) = match event.model.as_deref() {
            Some(model) => {
                let id = interner.intern(model);
                (Some(id), id, id)
            }
            None => (None, *unknown_model_key, *unknown_model_label),
        };

        let supplement = MESSAGES
            && interner
                .lookup
                .get(event.session_id.as_str())
                .and_then(|id| session_index.get(id))
                .is_some_and(|index| sessions[*index].hourly_unavailable);
        if !supplement {
            let (daily, daily_index) = if MESSAGES {
                (additional_daily, additional_daily_index)
            } else {
                (daily, daily_index)
            };
            let daily_key = (day_id, model_key_id, project_key_id);
            if let Some(&index) = daily_index.get(&daily_key) {
                let row = &mut daily[index];
                row.totals.add(&event);
                row.metric.fold(&metric);
            } else {
                let project_label_id = interner.intern(&event.project_label);
                let repo_id = interner.intern_opt(event.repo_id.as_deref());
                let worktree_id = interner.intern_opt(event.worktree_id.as_deref());
                let mut totals = Totals::default();
                totals.add(&event);
                let index = daily.len();
                daily.push(DailyBucket {
                    day: day_id,
                    model: model_opt_id,
                    project_key: project_key_id,
                    project_label: project_label_id,
                    repo_id,
                    worktree_id,
                    totals,
                    metric,
                });
                daily_index.insert(daily_key, index);
            }
        }

        if *projection == Projection::Daily {
            return Ok(());
        }

        let session_id = interner.intern(&event.session_id);
        let timestamp_id = interner.intern(&event.timestamp);
        let project_label_id = interner.intern(&event.project_label);
        let repo_id = interner.intern_opt(event.repo_id.as_deref());
        let worktree_id = interner.intern_opt(event.worktree_id.as_deref());

        let index = if let Some(&index) = session_index.get(&session_id) {
            index
        } else {
            let index = sessions.len();
            sessions.push(Session::new(session_id, timestamp_id, *provider));
            session_index.insert(session_id, index);
            index
        };
        let session = &mut sessions[index];

        let is_session_precision = event.time_precision.as_deref() == Some("session");
        session.hourly_unavailable |= is_session_precision;

        if *projection == Projection::Retained && !is_session_precision {
            let retained_ok = if *cached_ts_id == Some(timestamp_id) {
                *cached_ts_retained
            } else {
                let ok = chrono::DateTime::parse_from_rfc3339(&event.timestamp)
                    .is_ok_and(|time| time.timestamp_millis() >= *retention_cutoff_ms);
                *cached_ts_id = Some(timestamp_id);
                *cached_ts_retained = ok;
                ok
            };
            if retained_ok {
                session.retained.push(RetainedEvent {
                    timestamp: timestamp_id,
                    model: model_opt_id,
                    day: day_id,
                    project_key: project_key_id,
                    project_label: project_label_id,
                    repo_id,
                    worktree_id,
                    input_tokens: event.input_tokens,
                    cached_input_tokens: event.cached_input_tokens,
                    output_tokens: event.output_tokens,
                    reasoning_output_tokens: event.reasoning_output_tokens,
                    total_tokens: event.total_tokens,
                    metric,
                });
            }
        }

        if supplement {
            let coverage = message_coverage
                .entry(session_id)
                .or_insert_with(|| (Totals::default(), provider.empty()));
            coverage.0.add(&event);
            coverage.1.fold(&metric);
            return Ok(());
        }

        if timestamp_id != session.first_timestamp
            && event.timestamp.as_str() < interner.get(session.first_timestamp)
        {
            session.first_timestamp = timestamp_id;
        }
        if timestamp_id != session.last_timestamp
            && event.timestamp.as_str() > interner.get(session.last_timestamp)
        {
            session.last_timestamp = timestamp_id;
        }

        session.totals.add(&event);
        session.metric.fold(&metric);

        let location = session.locations.find_or_insert(
            project_key_id,
            |row| row.location_key,
            || {
                let mut totals = Totals::default();
                totals.add(&event);
                LocationBucket {
                    location_key: project_key_id,
                    project_label: project_label_id,
                    repo_id,
                    worktree_id,
                    totals,
                    metric,
                }
            },
            |row| {
                row.totals.add(&event);
                row.metric.fold(&metric);
            },
        );
        let model = session.models.find_or_insert(
            model_key_id,
            |row| row.model_key,
            || {
                let mut totals = Totals::default();
                totals.add(&event);
                ModelBucket {
                    model_key: model_key_id,
                    model_label: model_label_id,
                    totals,
                    metric,
                }
            },
            |row| {
                row.totals.add(&event);
                row.metric.fold(&metric);
            },
        );
        let lm_key = (location as u32, model as u32);
        session.location_models.find_or_insert(
            lm_key,
            |row| row.key,
            || {
                let mut totals = Totals::default();
                totals.add(&event);
                LocationModelBucket {
                    key: lm_key,
                    location_key: project_key_id,
                    repo_id,
                    worktree_id,
                    model_key: model_key_id,
                    model_label: model_label_id,
                    totals,
                    metric,
                }
            },
            |row| {
                row.totals.add(&event);
                row.metric.fold(&metric);
            },
        );
        Ok(())
    }

    pub(crate) fn finish(self) -> Aggregation {
        let Self {
            interner,
            mut sessions,
            mut daily,
            mut daily_index,
            mut additional_daily,
            unknown_model_key,
            collator,
            message_coverage,
            ..
        } = self;
        for session in &mut sessions {
            if let Some((messages, metric)) = message_coverage.get(&session.id) {
                session.hourly_unavailable = messages.total < session.totals.total
                    || messages.input < session.totals.input
                    || messages.cached < session.totals.cached
                    || messages.output < session.totals.output
                    || messages.reasoning < session.totals.reasoning
                    || metric.cache_written() < session.metric.cache_written();
            }
            session.finish();
        }
        sessions.sort_by(|left, right| {
            if right.last_timestamp == left.last_timestamp {
                Ordering::Equal
            } else {
                collator.compare(
                    interner.get(right.last_timestamp),
                    interner.get(left.last_timestamp),
                )
            }
        });
        let compare_daily = |left: &DailyBucket, right: &DailyBucket| {
            if left.day == right.day {
                if left.project_label == right.project_label {
                    Ordering::Equal
                } else {
                    collator.compare(
                        interner.get(left.project_label),
                        interner.get(right.project_label),
                    )
                }
            } else {
                collator.compare(interner.get(left.day), interner.get(right.day))
            }
        };
        if !additional_daily.is_empty() {
            daily.sort_by(&compare_daily);
            additional_daily.sort_by(&compare_daily);
            daily_index.clear();
            for (index, row) in daily.iter().enumerate() {
                daily_index.insert(
                    (
                        row.day,
                        row.model.unwrap_or(unknown_model_key),
                        row.project_key,
                    ),
                    index,
                );
            }
            for row in additional_daily {
                let key = (
                    row.day,
                    row.model.unwrap_or(unknown_model_key),
                    row.project_key,
                );
                if let Some(&index) = daily_index.get(&key) {
                    daily[index].totals.fold(row.totals);
                    daily[index].metric.fold(&row.metric);
                } else {
                    daily_index.insert(key, daily.len());
                    daily.push(row);
                }
            }
        }
        daily.sort_by(compare_daily);

        Aggregation {
            interner,
            sessions,
            daily_aggregates: daily,
        }
    }
}
const MAX_CACHED_COLLATORS: usize = 16;

#[derive(Debug)]
pub(crate) struct CollatorHandle(Rc<CollatorBorrowed<'static>>);

impl Deref for CollatorHandle {
    type Target = CollatorBorrowed<'static>;

    fn deref(&self) -> &Self::Target {
        &self.0
    }
}

thread_local! {
    static COLLATOR_CACHE: RefCell<HashMap<String, Rc<CollatorBorrowed<'static>>>> =
        RefCell::new(HashMap::new());
}

pub(crate) fn create_collator(locale: &str) -> Result<CollatorHandle, UsageError> {
    COLLATOR_CACHE.with(|cache| {
        let mut cache = cache.borrow_mut();
        if let Some(collator) = cache.get(locale) {
            return Ok(CollatorHandle(Rc::clone(collator)));
        }
        let parsed: icu_locale::Locale = locale
            .parse()
            .map_err(|error| UsageError::Collation(format!("{error}")))?;
        let collator = Rc::new(
            Collator::try_new(parsed.into(), Default::default())
                .map_err(|error| UsageError::Collation(error.to_string()))?,
        );
        if cache.len() < MAX_CACHED_COLLATORS {
            cache.insert(locale.to_string(), Rc::clone(&collator));
        }
        Ok(CollatorHandle(collator))
    })
}
