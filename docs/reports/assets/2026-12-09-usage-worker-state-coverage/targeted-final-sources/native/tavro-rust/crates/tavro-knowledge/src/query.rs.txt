use std::collections::HashSet;

use crate::contract::js_whitespace;
use crate::{
    CardSummary, CardType, KnowledgeCard, KnowledgeError, Result, SearchInput, Utf16Snippet,
};

pub(crate) fn search_cards(
    cards: &[KnowledgeCard],
    input: &SearchInput,
) -> Result<Vec<CardSummary>> {
    let mut seen = HashSet::new();
    let terms: Vec<String> = input
        .query
        .to_lowercase()
        .split(js_whitespace)
        .filter(|term| !term.is_empty())
        .filter(|term| seen.insert((*term).to_owned()))
        .map(str::to_owned)
        .collect();
    let mut scored = Vec::new();
    for card in cards {
        if input.card_type.is_some_and(|kind| kind != card.card_type) {
            continue;
        }
        let fields = [
            card.title.to_lowercase(),
            card.tags.join(" ").to_lowercase(),
            card.body.to_lowercase(),
            card.project.as_deref().unwrap_or("").to_lowercase(),
        ];
        if !terms
            .iter()
            .all(|term| fields.iter().any(|field| field.contains(term)))
        {
            continue;
        }
        let score: usize = terms
            .iter()
            .map(|term| {
                usize::from(fields[0].contains(term)) * 8
                    + usize::from(fields[1].contains(term)) * 4
                    + usize::from(fields[2].contains(term))
            })
            .sum();
        scored.push((card, score));
    }
    scored.sort_by_key(|entry| std::cmp::Reverse(entry.1));
    scored
        .into_iter()
        .map(|(card, _)| summarize_card(card, &terms))
        .collect()
}

pub(crate) fn summarize_card(card: &KnowledgeCard, terms: &[String]) -> Result<CardSummary> {
    if card.card_type == CardType::Memory {
        return Err(KnowledgeError::NotFound);
    }
    let text = card.body.replace("\r\n", " ").replace('\n', " ");
    let lower = text.to_lowercase();
    let position = terms
        .iter()
        .find_map(|term| {
            lower
                .find(term)
                .map(|index| lower[..index].encode_utf16().count())
        })
        .unwrap_or(0);
    let units: Vec<u16> = text.encode_utf16().collect();
    let start = position.saturating_sub(160).min(units.len());
    let end = (position + 160).min(units.len());
    let mut snippet = Vec::new();
    if start > 0 {
        snippet.push('…' as u16);
    }
    snippet.extend_from_slice(&units[start..end]);
    if end < units.len() {
        snippet.push('…' as u16);
    }
    Ok(CardSummary {
        id: card.id.clone(),
        revision: card.revision,
        card_type: card.card_type,
        title: card.title.clone(),
        tags: card.tags.clone(),
        project: card.project.clone(),
        updated_at: card.updated_at.clone(),
        snippet: Utf16Snippet(snippet),
    })
}
