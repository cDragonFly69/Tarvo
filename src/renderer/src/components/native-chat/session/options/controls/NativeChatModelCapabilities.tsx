import { Brain, Image as ImageIcon, Layers, Zap } from 'lucide-react'
import { useTranslate } from '@/i18n/use-translate'

// Display metadata from the supplied picker applies only to exact model IDs already in the catalog.
const imageAndReasoning = new Set([
  'gpt-5.6-sol',
  'gpt-5.6-terra',
  'gpt-5.5',
  'claude-opus-5',
  'claude-sonnet-5',
  'grok-4.7',
  'grok-4.6',
  'grok-4.20',
  'grok-4.5',
  'gemini-3.8-flash',
  'gemini-3.1-pro'
])
const imageOnly = new Set(['gpt-5.6-luna', 'claude-haiku-4.5', 'gemini-3.1-flash-image'])
const fastModels = new Set([
  'gpt-5.6-terra',
  'gpt-5.6-luna',
  'gpt-6-astra',
  'claude-haiku-4.5',
  'gemini-3.8-flash',
  'deepseek-flash'
])

function CapabilityLabel({
  icon,
  label,
  tone = 'muted'
}: {
  icon: React.ReactNode
  label: string
  tone?: 'muted' | 'fast'
}): React.JSX.Element {
  return (
    <span
      className={
        tone === 'fast'
          ? 'inline-flex shrink-0 items-center gap-1 text-2xs leading-none text-amber-600/90 dark:text-amber-400/90'
          : 'inline-flex shrink-0 items-center gap-1 text-2xs leading-none text-muted-foreground'
      }
    >
      {icon}
      <span>{label}</span>
    </span>
  )
}

export function NativeChatModelCapabilities({
  model,
  listedFastMode,
  hasEffort
}: {
  model: string
  listedFastMode?: boolean
  hasEffort: boolean
}) {
  const t = useTranslate()
  const both = imageAndReasoning.has(model)
  const reasoning = both || hasEffort || model.startsWith('grok-')
  const fast = listedFastMode ?? fastModels.has(model)
  const image = both || imageOnly.has(model)
  return (
    <span aria-hidden className="inline-flex shrink-0 items-center gap-2.5">
      {reasoning && (
        <CapabilityLabel
          icon={<Brain className="size-3 text-muted-foreground" />}
          label={t('modelRoute.capability.thinking', 'Thinking')}
        />
      )}
      {fast && (
        <CapabilityLabel
          icon={<Zap className="size-3" />}
          label={t('modelRoute.capability.fast', 'Fast')}
          tone="fast"
        />
      )}
      {!fast && (
        <CapabilityLabel
          icon={<Layers className="size-3 text-muted-foreground" />}
          label={t('modelRoute.capability.tools', 'Tools')}
        />
      )}
      {image && !reasoning && (
        <CapabilityLabel
          icon={<ImageIcon className="size-3 text-muted-foreground" />}
          label={t('components.native-chat.transcript.imageFallback', 'Image')}
        />
      )}
    </span>
  )
}
