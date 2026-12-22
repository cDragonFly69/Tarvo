import { Check, ChevronDown, ChevronRight, Copy } from 'lucide-react'
import { useState } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { useIntlLocale, useTranslate } from '@/i18n/use-translate'
import type {
  SkillLeaderboardItem,
  SkillSourceGroup
} from '../../../../../shared/skill-stats/skill-stats-types'
import { formatCount } from '../t3-code/usage-format'

function groupLabel(group: SkillSourceGroup | null, t: ReturnType<typeof useTranslate>): string {
  switch (group) {
    case 'personal':
      return t('skillStats.groupPersonal', 'Personal')
    case 'plugin':
      return t('skillStats.groupPlugin', 'Plugin')
    case 'builtin':
      return t('skillStats.groupBuiltin', 'Built-in')
    default:
      return t('skillStats.groupExternal', 'External')
  }
}

function formatDateTime(timestamp: number, locale: string): string {
  if (!timestamp || !Number.isFinite(timestamp)) {
    return '—'
  }
  return new Intl.DateTimeFormat(locale, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit'
  }).format(timestamp)
}

export function SkillStatsLeaderboard({ items }: { items: readonly SkillLeaderboardItem[] }) {
  const t = useTranslate()
  const locale = useIntlLocale()
  const [expandedId, setExpandedId] = useState<string | null>(null)
  const [copiedName, setCopiedName] = useState<string | null>(null)

  const handleCopyCommand = async (skillName: string): Promise<void> => {
    const command = `$${skillName}`
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(command)
      }
      setCopiedName(skillName)
      toast.success(t('skillStats.copiedCommand', 'Copied {{command}}', { command }))
      setTimeout(() => {
        setCopiedName((prev) => (prev === skillName ? null : prev))
      }, 1500)
    } catch {
      toast.error(t('skillStats.copyFailed', 'Failed to copy command'))
    }
  }

  return (
    <section
      className="flex flex-col gap-3 rounded-xl border border-border/70 bg-card p-5"
      aria-label={t('skillStats.leaderboardTitle', 'Skill usage leaderboard')}
    >
      <div className="flex items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-semibold text-foreground">
            {t('skillStats.leaderboardTitle', 'Skill usage leaderboard')}
          </h3>
          <p className="text-xs text-muted-foreground">
            {t('skillStats.leaderboardSubtitle', 'Click a skill to inspect recent sessions')}
          </p>
        </div>
        <span className="text-xs text-muted-foreground tabular-nums">
          {t('skillStats.leaderboardCount', '{{total}} skills', {
            total: formatCount(items.length, locale)
          })}
        </span>
      </div>

      {items.length === 0 ? (
        <p className="rounded-lg border border-dashed border-border/60 py-8 text-center text-xs text-muted-foreground">
          {t('skillStats.leaderboardEmpty', 'No matching skill invocations in this window.')}
        </p>
      ) : (
        <div className="flex flex-col divide-y divide-border/60">
          {items.map((item, index) => {
            const isExpanded = expandedId === item.id
            const isCopied = copiedName === item.name
            return (
              <div key={item.id} className="py-2.5 first:pt-0 last:pb-0">
                <div className="flex items-center justify-between gap-3">
                  <button
                    type="button"
                    onClick={() => setExpandedId(isExpanded ? null : item.id)}
                    aria-expanded={isExpanded}
                    className="flex min-w-0 flex-1 items-center gap-2.5 text-left transition-colors hover:text-foreground"
                  >
                    <span className="flex size-5 shrink-0 items-center justify-center rounded-md bg-muted text-2xs font-medium text-muted-foreground tabular-nums">
                      {index + 1}
                    </span>
                    {isExpanded ? (
                      <ChevronDown className="size-3.5 shrink-0 text-muted-foreground" />
                    ) : (
                      <ChevronRight className="size-3.5 shrink-0 text-muted-foreground" />
                    )}
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <span className="truncate text-sm font-medium text-foreground">
                          {item.name}
                        </span>
                        <span className="inline-flex h-4 shrink-0 items-center rounded bg-muted px-1.5 text-[10px] font-medium text-muted-foreground">
                          {groupLabel(item.sourceGroup, t)}
                        </span>
                      </div>
                      {item.description ? (
                        <p className="truncate text-xs text-muted-foreground">{item.description}</p>
                      ) : null}
                    </div>
                  </button>

                  <div className="flex shrink-0 items-center gap-3">
                    <div className="hidden text-right sm:block">
                      <p className="text-xs font-medium text-foreground tabular-nums">
                        {t('skillStats.callsTotal', '{{total}} calls', {
                          total: formatCount(item.totalCount, locale)
                        })}
                      </p>
                      <p className="text-[11px] text-muted-foreground tabular-nums">
                        {t('skillStats.manualAutoSplit', 'M {{manual}} · A {{auto}}', {
                          manual: formatCount(item.manualCount, locale),
                          auto: formatCount(item.autoCount, locale)
                        })}
                      </p>
                    </div>
                    <span className="hidden w-24 text-right text-xs text-muted-foreground tabular-nums md:inline">
                      {formatDateTime(item.lastUsedAt, locale)}
                    </span>
                    <Button
                      type="button"
                      variant="outline"
                      size="xs"
                      onClick={() => void handleCopyCommand(item.name)}
                      className="h-7 gap-1 px-2 text-xs"
                      aria-label={t('skillStats.copySkillAria', 'Copy ${{name}}', {
                        name: item.name
                      })}
                    >
                      {isCopied ? (
                        <Check className="size-3 text-emerald-500" />
                      ) : (
                        <Copy className="size-3" />
                      )}
                      {t('skillStats.copySkill', 'Copy $skill')}
                    </Button>
                  </div>
                </div>

                {isExpanded ? (
                  <div className="mt-2.5 ml-8 rounded-lg border border-border/60 bg-muted/30 p-3">
                    <p className="mb-2 text-xs font-medium text-muted-foreground">
                      {t('skillStats.recentSessions', 'Recent sessions')}
                    </p>
                    {item.recentSessions.length === 0 ? (
                      <p className="text-xs text-muted-foreground">
                        {t('skillStats.noRecentSessions', 'No session details available.')}
                      </p>
                    ) : (
                      <ul className="flex flex-col gap-1.5">
                        {item.recentSessions.map((session) => (
                          <li
                            key={`${session.sessionId}-${session.timestamp}`}
                            className="flex items-center justify-between gap-2 text-xs"
                          >
                            <span className="min-w-0 truncate text-foreground">
                              {session.sessionTitle || session.sessionId}
                            </span>
                            <span className="shrink-0 text-muted-foreground tabular-nums">
                              {`${session.engine} · ${session.trigger === 'manual' ? t('skillStats.triggerManual', 'Manual') : t('skillStats.triggerAuto', 'Auto')} · ${formatDateTime(session.timestamp, locale)}`}
                            </span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                ) : null}
              </div>
            )
          })}
        </div>
      )}
    </section>
  )
}
