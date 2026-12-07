import type { Translate } from '@/i18n/use-translate'
import type { ImageStudioJob } from '../../../../shared/tavro-tools/image-studio-contract'
import type { KnowledgeCardSummary } from '../../../../shared/tavro-tools/knowledge-contract'

export function imageJobLabel(t: Translate, state: ImageStudioJob['state']): string {
  const labels: Record<ImageStudioJob['state'], string> = {
    queued: t('tavroTools.image.queued', 'Waiting to start'),
    running: t('tavroTools.image.running', 'Generating'),
    completed: t('tavroTools.image.completed', 'Completed'),
    paused: t('tavroTools.image.paused', 'Quota exhausted'),
    failed: t('tavroTools.image.failed', 'Failed'),
    cancelled: t('tavroTools.image.cancelled', 'Stopped'),
    unconfirmed: t('tavroTools.image.unconfirmed', 'Result unconfirmed')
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
    concept: t('tavroTools.knowledgeTypes.concept', 'Concept'),
    qa: t('tavroTools.knowledgeTypes.qa', 'Q&A'),
    problem: t('tavroTools.knowledgeTypes.problem', 'Problem review'),
    project: t('tavroTools.knowledgeTypes.project', 'Open source project'),
    video: t('tavroTools.knowledgeTypes.video', 'Video notes'),
    skill: t('tavroTools.knowledgeTypes.skill', 'Skills and tools'),
    insight: t('tavroTools.knowledgeTypes.insight', 'Insight'),
    delivery: t('tavroTools.knowledgeTypes.delivery', 'Delivery summary'),
    review: t('tavroTools.knowledgeTypes.review', 'Periodic review'),
    note: t('tavroTools.knowledgeTypes.note', 'Note')
  }
  return labels[type]
}
