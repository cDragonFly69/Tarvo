import type { Translate } from '@/i18n/use-translate'
import type { ImageStudioJob } from '../../../../shared/dravion-tools/image-studio-contract'
import type { KnowledgeCardSummary } from '../../../../shared/dravion-tools/knowledge-contract'

export function imageJobLabel(t: Translate, state: ImageStudioJob['state']): string {
  const labels: Record<ImageStudioJob['state'], string> = {
    queued: t('dravionTools.image.queued', 'Waiting to start'),
    running: t('dravionTools.image.running', 'Generating'),
    completed: t('dravionTools.image.completed', 'Completed'),
    paused: t('dravionTools.image.paused', 'Quota exhausted'),
    failed: t('dravionTools.image.failed', 'Failed'),
    cancelled: t('dravionTools.image.cancelled', 'Stopped'),
    unconfirmed: t('dravionTools.image.unconfirmed', 'Result unconfirmed')
  }
  return labels[state]
}

export function imageAttemptLabel(
  t: Translate,
  state: ImageStudioJob['attempts'][number]['state']
): string {
  if (state === 'quota') {
    return imageJobLabel(t, 'paused')
  }
  return imageJobLabel(t, state)
}

export function knowledgeTypeLabel(t: Translate, type: KnowledgeCardSummary['type']): string {
  const labels: Record<KnowledgeCardSummary['type'], string> = {
    concept: t('dravionTools.knowledgeTypes.concept', 'Concept'),
    qa: t('dravionTools.knowledgeTypes.qa', 'Q&A'),
    problem: t('dravionTools.knowledgeTypes.problem', 'Problem review'),
    project: t('dravionTools.knowledgeTypes.project', 'Open source project'),
    video: t('dravionTools.knowledgeTypes.video', 'Video notes'),
    skill: t('dravionTools.knowledgeTypes.skill', 'Skills and tools'),
    insight: t('dravionTools.knowledgeTypes.insight', 'Insight'),
    delivery: t('dravionTools.knowledgeTypes.delivery', 'Delivery summary'),
    review: t('dravionTools.knowledgeTypes.review', 'Periodic review'),
    note: t('dravionTools.knowledgeTypes.note', 'Note')
  }
  return labels[type]
}
