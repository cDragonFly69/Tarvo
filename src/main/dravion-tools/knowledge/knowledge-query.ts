import type {
  KnowledgeCardSummary,
  KnowledgeSearchInput
} from '../../../shared/dravion-tools/knowledge-contract'
import type { KnowledgeCard } from './knowledge-card'

export function summarizeKnowledgeCard(
  card: KnowledgeCard,
  terms: string[] = []
): KnowledgeCardSummary {
  if (card.type === 'memory') {
    throw new Error('找不到知识卡片。')
  }
  const text = card.body.replace(/\r?\n/g, ' ')
  const position =
    terms.map((term) => text.toLowerCase().indexOf(term)).find((index) => index >= 0) ?? 0
  const radius = 160
  const start = Math.max(0, position - radius)
  const end = Math.min(text.length, position + radius)
  const { id, title, type, revision, tags, project, updatedAt } = card
  return {
    id,
    title,
    type,
    revision,
    tags: [...tags],
    project,
    updatedAt,
    snippet: `${start ? '…' : ''}${text.slice(start, end)}${end < text.length ? '…' : ''}`
  }
}

export function searchKnowledgeCards(
  cards: KnowledgeCard[],
  input: KnowledgeSearchInput
): KnowledgeCardSummary[] {
  const terms = [...new Set(input.query.toLowerCase().split(/\s+/u).filter(Boolean))]
  return cards
    .filter((card) => input.type === undefined || input.type === card.type)
    .flatMap((card) => {
      const [title, tags, body, project] = [
        card.title,
        card.tags.join(' '),
        card.body,
        card.project ?? ''
      ].map((value) => value.toLowerCase())
      if (
        !terms.every((term) => [title, tags, body, project].some((field) => field.includes(term)))
      ) {
        return []
      }
      const score = terms.reduce(
        (value, term) =>
          value +
          (title.includes(term) ? 8 : 0) +
          (tags.includes(term) ? 4 : 0) +
          (body.includes(term) ? 1 : 0),
        0
      )
      return [{ card, score }]
    })
    .sort((left, right) => right.score - left.score)
    .map(({ card }) => summarizeKnowledgeCard(card, terms))
}
