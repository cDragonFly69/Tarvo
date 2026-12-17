import { translate } from '@/i18n/i18n'
import type { Translate } from '@/i18n/use-translate'
import type { WorkerQuotaSwitchPolicy } from '../../../../../shared/settings/worker-quota-switch-policy'
import { searchKeywords } from '../search/settings-search-keywords'

export function getWorkerQuotaSwitchTitle(t: Translate = translate): string {
  return t('settings.orchestration.workerQuotaSwitch.title', 'Worker quota switch')
}

export function getWorkerQuotaSwitchDescription(t: Translate = translate): string {
  return t(
    'settings.orchestration.workerQuotaSwitch.description',
    'What Tavro does when a worker reaches its quota limit.'
  )
}

export function getWorkerQuotaSwitchModeLabel(
  policy: WorkerQuotaSwitchPolicy,
  t: Translate = translate
): string {
  switch (policy) {
    case 'smart':
      return t('settings.orchestration.workerQuotaSwitch.smartLabel', 'Smart (recommended)')
    case 'auto':
      return t('settings.orchestration.workerQuotaSwitch.autoLabel', 'Always auto-switch')
    case 'ask':
      return t('settings.orchestration.workerQuotaSwitch.askLabel', 'Always ask me')
  }
}

export function getWorkerQuotaSwitchModeDescription(
  policy: WorkerQuotaSwitchPolicy,
  t: Translate = translate
): string {
  switch (policy) {
    case 'smart':
      return t(
        'settings.orchestration.workerQuotaSwitch.smartDescription',
        'Automatically hands over to another account on the same engine while one has quota left. Cross-engine switches ask you first.'
      )
    case 'auto':
      return t(
        'settings.orchestration.workerQuotaSwitch.autoDescription',
        'Automatically hands over to the same engine first, then to any other available route. Asks you only when nothing is available.'
      )
    case 'ask':
      return t(
        'settings.orchestration.workerQuotaSwitch.askDescription',
        'Always pauses the worker and lets you pick the provider, account, model and reasoning level before switching.'
      )
  }
}

export function getWorkerQuotaSwitchSearchKeywords(): string[] {
  return searchKeywords([
    { key: 'settings.orchestration.workerQuotaSwitch.keywordQuota', fallback: 'quota' },
    { key: 'settings.orchestration.workerQuotaSwitch.keywordLimit', fallback: 'limit' },
    { key: 'settings.orchestration.workerQuotaSwitch.keywordSwitch', fallback: 'switch' },
    { key: 'settings.orchestration.workerQuotaSwitch.keywordHandover', fallback: 'handover' },
    { key: 'settings.orchestration.workerQuotaSwitch.keywordAccount', fallback: 'account' },
    { key: 'settings.orchestration.workerQuotaSwitch.keywordPolicy', fallback: 'policy' }
  ])
}
