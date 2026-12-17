// Loads cached CC Switch providers, quota windows and official models once for one or many workers.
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

type WorkerQuotaSwitchSources = {
  ccProviders: NonNullable<Parameters<typeof buildWorkerQuotaSwitchCatalog>[0]['ccProviders']>
  officialModels: NonNullable<Parameters<typeof buildWorkerQuotaSwitchCatalog>[0]['officialModels']>
  rateLimits: Parameters<typeof buildWorkerQuotaSwitchCatalog>[0]['rateLimits']
  settings: Parameters<typeof buildWorkerQuotaSwitchCatalog>[0]['settings']
  loading: boolean
  error: string
  t: Parameters<typeof buildWorkerQuotaSwitchCatalog>[0]['t']
}

function useWorkerQuotaSwitchSources(): WorkerQuotaSwitchSources {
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
    () => ({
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

export function useWorkerQuotaSwitchCatalog(
  block: BotWorkerQuotaFallbackBlock | null
): WorkerQuotaSwitchCatalog {
  const sources = useWorkerQuotaSwitchSources()
  return useMemo(() => buildWorkerQuotaSwitchCatalog({ ...sources, block }), [block, sources])
}

export type WorkerQuotaSwitchCatalogMap = {
  byBlockId: ReadonlyMap<string, WorkerQuotaSwitchCatalog>
  loading: boolean
  error: string
}

/** Builds one catalog per blocked worker, keyed by its block id, from the same source snapshot. */
export function useWorkerQuotaSwitchCatalogs(
  blocks: readonly BotWorkerQuotaFallbackBlock[]
): WorkerQuotaSwitchCatalogMap {
  const sources = useWorkerQuotaSwitchSources()
  return useMemo(() => {
    const byBlockId = new Map<string, WorkerQuotaSwitchCatalog>()
    for (const block of blocks) {
      byBlockId.set(block.id, buildWorkerQuotaSwitchCatalog({ ...sources, block }))
    }
    return { byBlockId, loading: sources.loading, error: sources.error }
  }, [blocks, sources])
}
