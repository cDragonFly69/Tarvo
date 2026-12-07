import { Palette } from 'lucide-react'
import { useActiveProjectSkillRuntime } from '@/hooks/skills/runtime/useActiveProjectSkillRuntime'
import { useTranslate } from '@/i18n/use-translate'
import type { DiscoveredSkill } from '../../../../../shared/skills/discovery/skills'
import { AgentSkillSetupPanel } from '../setup/AgentSkillSetupPanel'

export const FEATURED_SKILL_NAME = 'gemini-frontend-design'

export function FeaturedSkillCatalog({
  skills,
  loading,
  error,
  onRecheck
}: {
  skills: readonly DiscoveredSkill[]
  loading: boolean
  error: string | null
  onRecheck: () => void | Promise<unknown>
}): React.JSX.Element {
  const t = useTranslate()
  const runtime = useActiveProjectSkillRuntime()
  const installed = skills.some(
    (skill) =>
      skill.installed &&
      skill.sourceKind === 'home' &&
      (skill.name === FEATURED_SKILL_NAME || skill.bundledName === FEATURED_SKILL_NAME)
  )

  return (
    <AgentSkillSetupPanel
      className="mb-3"
      title={FEATURED_SKILL_NAME}
      description={t(
        'auto.components.skills.FeaturedSkillCatalog.description',
        'Design polished web interfaces with layout, typography, color, and motion.'
      )}
      skillNames={[FEATURED_SKILL_NAME]}
      target={runtime.bundledSkillTarget}
      terminalRuntime={runtime.agentRuntime}
      installed={installed}
      loading={loading}
      error={runtime.installDisabledReason ?? error}
      installDisabled={Boolean(runtime.installDisabledReason)}
      icon={<Palette className="size-5" />}
      actionHint={
        <p className="text-xs text-muted-foreground">
          {t(
            'auto.components.skills.FeaturedSkillCatalog.usageHint',
            'Type / in chat ($ for Codex), select gemini-frontend-design, then describe your design.'
          )}
        </p>
      }
      onRecheck={onRecheck}
      freshnessSkillName={runtime.canUseSkillFreshness ? FEATURED_SKILL_NAME : undefined}
    />
  )
}
