// Loads the cached CC Switch providers, quota windows and official models for the switch card.
import { useMemo } from 'react'
import { useTranslate } from '@/i18n/use-translate'
import { useAppStore } from '@/store'
import { useCcSwitchProviders } from '@/hooks/use-cc-switch-providers'
import { useOfficialModelCatalog } from '@/hooks/use-cc-switch-model-catalog'
import type { BotWorkerQuotaFallbackBlock } from '../../../../shared/bots/bot-worker-quota-fallback'
import { clientModelBrand } from '../native-chat/session/options/controls/native-chat-model-brand'
import {
  buildWorkerQuotaSwitchCatalog,
  type WorkerQuotaSwitchCatalog
} from './worker-quota-switch-catalog'

export function useWorkerQuotaSwitchCatalog(
  block: BotWorkerQuotaFallbackBlock | null
): WorkerQuotaSwitchCatalog {
  const t = useTranslate()
  const rateLimits = useAppStore((state) => state.rateLimits)
  const settings = useAppStore((state) => state.settings)
  const claude = useCcSwitchProviders('claude')
  const codex = useCcSwitchProviders('codex')
  const antigravity = useCcSwitchProviders('antigravity')
  const claudeOfficial = useOfficialModelCatalog('claude', clientModelBrand('claude'))
  const codexOfficial = useOfficialModelCatalog('codex', clientModelBrand('codex'))
  const antigravityOfficial = useOfficialModelCatalog(
    'antigravity',
    clientModelBrand('antigravity')
  )
  return useMemo(
    () =>
      buildWorkerQuotaSwitchCatalog({
        block,
        ccProviders: {
          claude: claude.providers,
          codex: codex.providers,
          antigravity: antigravity.providers
        },
        officialModels: {
          claude: claudeOfficial.models,
          codex: codexOfficial.models,
          antigravity: antigravityOfficial.models
        },
        rateLimits,
        settings,
        loading: claude.loading || codex.loading || antigravity.loading,
        error: [claude.error, codex.error, antigravity.error].filter(Boolean).join('\n'),
        t
      }),
    [
      block,
      claude.providers,
      codex.providers,
      antigravity.providers,
      claudeOfficial.models,
      codexOfficial.models,
      antigravityOfficial.models,
      claude.loading,
      codex.loading,
      antigravity.loading,
      claude.error,
      codex.error,
      antigravity.error,
      rateLimits,
      settings,
      t
    ]
  )
}
