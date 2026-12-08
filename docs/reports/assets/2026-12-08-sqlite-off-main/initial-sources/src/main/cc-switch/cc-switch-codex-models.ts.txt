import { z } from 'zod'
import { lazyZodSchema } from '../../shared/schema/lazy-zod-schema'
import { isCcSwitchModelId, type CcSwitchModel } from '../../shared/cc-switch/cc-switch-types'

const codexCatalog = lazyZodSchema(() =>
  z.object({
    models: z
      .array(
        z.object({
          slug: z.string().refine(isCcSwitchModelId),
          display_name: z.string().max(512),
          visibility: z.string(),
          priority: z.number().finite().optional(),
          supported_reasoning_levels: z
            .array(z.object({ effort: z.string().regex(/^[a-z0-9_-]{1,32}$/i) }))
            .max(16)
            .optional()
        })
      )
      .max(2048)
  })
)

export function parseCcSwitchCodexModels(input: unknown): CcSwitchModel[] {
  const parsed = codexCatalog.parse(input)
  return parsed.models
    .filter((model) => model.visibility === 'list')
    .sort((a, b) => (a.priority ?? Infinity) - (b.priority ?? Infinity))
    .map((model) => {
      if (/\p{Cc}/u.test(model.display_name)) {
        throw new Error('The official Codex model catalog contains an invalid model label.')
      }
      return {
        id: model.slug,
        label: model.display_name || model.slug,
        reasoningLevels: model.supported_reasoning_levels?.map((level) => level.effort) ?? [],
        ...(model.supported_reasoning_levels?.length === 0
          ? { reasoningUnavailable: true as const }
          : {})
      }
    })
}
