// Rust port of cross-database Antigravity candidate deduplication and model learning.
// Preserves semantics ported from pingdotgg/t3code@734ca3feeb356a3525439d52c8890bd5cee7f3b7 (MIT).

use crate::antigravity_models::{
    AntigravityDatabaseData, AntigravityTokenTotals, AntigravityUsageFile, AntigravityUsageRecord,
    UsageCandidate, antigravity_model_id_fallback, remember_antigravity_model,
    with_antigravity_rate_model,
};
use std::collections::{BTreeMap, HashMap};

pub struct PendingAntigravityDatabase {
    pub root: String,
    pub path: String,
    pub data: AntigravityDatabaseData,
}

struct Group {
    record: AntigravityUsageRecord,
    model_quality: u8,
    timestamp_quality: u8,
    parent: usize,
    size: usize,
    owner: usize,
    file_index: usize,
}

fn find(groups: &mut [Group], mut index: usize) -> usize {
    let mut root = index;
    while groups[root].parent != root {
        root = groups[root].parent;
    }
    while index != root {
        let parent = groups[index].parent;
        groups[index].parent = root;
        index = parent;
    }
    root
}

fn merge(groups: &mut [Group], left: usize, right: usize) -> usize {
    let mut a = find(groups, left);
    let mut b = find(groups, right);
    if a == b {
        return a;
    }
    if groups[a].size < groups[b].size {
        std::mem::swap(&mut a, &mut b);
    }

    let first_is_target = groups[a].owner < groups[b].owner;
    let best_model_from_source = if groups[b].model_quality == groups[a].model_quality {
        !first_is_target
    } else {
        groups[b].model_quality > groups[a].model_quality
    };
    let best_time_from_source = groups[b].timestamp_quality > groups[a].timestamp_quality
        || (groups[b].timestamp_quality == groups[a].timestamp_quality
            && groups[b].record.timestamp_ms < groups[a].record.timestamp_ms);

    let totals = AntigravityTokenTotals {
        uncached_input_tokens: groups[a]
            .record
            .totals
            .uncached_input_tokens
            .max(groups[b].record.totals.uncached_input_tokens),
        cached_input_tokens: groups[a]
            .record
            .totals
            .cached_input_tokens
            .max(groups[b].record.totals.cached_input_tokens),
        cache_creation_tokens: groups[a]
            .record
            .totals
            .cache_creation_tokens
            .max(groups[b].record.totals.cache_creation_tokens),
        output_tokens: groups[a]
            .record
            .totals
            .output_tokens
            .max(groups[b].record.totals.output_tokens),
        reasoning_tokens: groups[a]
            .record
            .totals
            .reasoning_tokens
            .max(groups[b].record.totals.reasoning_tokens),
    };

    let best_timestamp_ms = if best_time_from_source {
        groups[b].record.timestamp_ms
    } else {
        groups[a].record.timestamp_ms
    };
    let best_timestamp_quality = if best_time_from_source {
        groups[b].timestamp_quality
    } else {
        groups[a].timestamp_quality
    };
    let best_model_quality = if best_model_from_source {
        groups[b].model_quality
    } else {
        groups[a].model_quality
    };

    if !first_is_target {
        let (left_slice, right_slice) = if a < b {
            let (l, r) = groups.split_at_mut(b);
            (&mut l[a], &mut r[0])
        } else {
            let (l, r) = groups.split_at_mut(a);
            (&mut r[0], &mut l[b])
        };
        std::mem::swap(&mut left_slice.record, &mut right_slice.record);
        if !best_model_from_source {
            left_slice.record.model = std::mem::take(&mut right_slice.record.model);
        }
        left_slice.owner = right_slice.owner;
        left_slice.file_index = right_slice.file_index;
    } else if best_model_from_source {
        let best_model = std::mem::take(&mut groups[b].record.model);
        groups[a].record.model = best_model;
    }

    groups[a].record.timestamp_ms = best_timestamp_ms;
    groups[a].record.totals = totals;
    groups[a].timestamp_quality = best_timestamp_quality;
    groups[a].model_quality = best_model_quality;
    let source_size = groups[b].size;
    groups[a].size += source_size;
    groups[b].parent = a;
    a
}

pub fn resolve_antigravity_candidates(
    pending: Vec<PendingAntigravityDatabase>,
) -> Vec<AntigravityUsageFile> {
    let mut models: BTreeMap<u64, Option<String>> = BTreeMap::new();
    for item in &pending {
        for (id, model) in &item.data.models {
            remember_antigravity_model(&mut models, *id, model.as_deref());
        }
    }

    let mut files: Vec<AntigravityUsageFile> = pending
        .iter()
        .map(|item| AntigravityUsageFile {
            root: item.root.clone(),
            path: item.path.clone(),
            records: Vec::new(),
        })
        .collect();

    let total_candidates: usize = pending.iter().map(|item| item.data.candidates.len()).sum();
    let mut identities: HashMap<String, usize> = HashMap::with_capacity(total_candidates);
    let mut groups: Vec<Group> = Vec::with_capacity(total_candidates);

    for (file_index, item) in pending.into_iter().enumerate() {
        for candidate in item.data.candidates {
            let UsageCandidate {
                mut record,
                model_id,
                model_quality,
                keys,
                timestamp_quality,
            } = candidate;

            let learned_entry = models.get(&model_id);
            let learned = learned_entry.and_then(|v| v.as_deref());
            let fallback = if matches!(learned_entry, Some(None)) {
                None
            } else {
                antigravity_model_id_fallback(model_id)
            };

            let resolved_model = if model_quality == 4 && !record.model.is_empty() {
                record.model.clone()
            } else if let Some(m) = learned.filter(|s| !s.is_empty()) {
                m.to_string()
            } else if let Some(m) = fallback {
                m.to_string()
            } else if !record.model.is_empty() {
                record.model.clone()
            } else if model_id > 0 {
                format!("antigravity-model-{model_id}")
            } else {
                "antigravity-unknown".to_string()
            };

            let resolved_quality = if model_quality == 4 {
                4
            } else if learned.is_some_and(|s| !s.is_empty()) {
                3
            } else if fallback.is_some() {
                2
            } else {
                model_quality
            };

            record.model = resolved_model;
            let index = groups.len();
            groups.push(Group {
                record,
                model_quality: resolved_quality,
                timestamp_quality,
                parent: index,
                size: 1,
                owner: index,
                file_index,
            });

            for key in keys {
                if let Some(&existing) = identities.get(&key) {
                    merge(&mut groups, index, existing);
                }
                identities.insert(key, index);
            }
        }
    }

    for (index, mut group) in groups.into_iter().enumerate() {
        if group.parent == index {
            with_antigravity_rate_model(&mut group.record);
            files[group.file_index].records.push(group.record);
        }
    }
    files
}
