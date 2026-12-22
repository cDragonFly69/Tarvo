import { ChevronDown, ChevronRight, FolderOpen } from 'lucide-react'
import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { useIntlLocale, useTranslate } from '@/i18n/use-translate'
import { revealInFileManager } from '@/lib/files/os-open/reveal-in-file-manager'
import { LOCAL_EXECUTION_HOST_ID } from '../../../../../shared/execution-host/execution-host'
import { SKILL_SOURCE_GROUPS } from '../../../../../shared/skill-stats/skill-stats-aggregator'
import type {
  SkillSourceGroup,
  SkillUnusedGroups
} from '../../../../../shared/skill-stats/skill-stats-types'
import { formatCount } from '../t3-code/usage-format'

function groupTitle(group: SkillSourceGroup, t: ReturnType<typeof useTranslate>): string {
  switch (group) {
    case 'personal':
      return t('skillStats.groupPersonal', 'Personal')
    case 'plugin':
      return t('skillStats.groupPlugin', 'Plugin')
    case 'builtin':
      return t('skillStats.groupBuiltin', 'Built-in')
  }
}

export function SkillStatsUnusedSection({
  unusedByGroup,
  totalUnused
}: {
  unusedByGroup: SkillUnusedGroups
  totalUnused: number
}) {
  const t = useTranslate()
  const locale = useIntlLocale()
  const [openGroups, setOpenGroups] = useState<Record<SkillSourceGroup, boolean>>({
    personal: true,
    plugin: true,
    builtin: false
  })

  const toggleGroup = (group: SkillSourceGroup) => {
    setOpenGroups((prev) => ({ ...prev, [group]: !prev[group] }))
  }

  return (
    <section
      className="flex flex-col gap-3 rounded-xl border border-border/70 bg-card p-5"
      aria-label={t('skillStats.unusedTitle', 'Unused skills')}
    >
      <div className="flex items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-semibold text-foreground">
            {t('skillStats.unusedTitle', 'Unused skills')}
          </h3>
          <p className="text-xs text-muted-foreground">
            {t(
              'skillStats.unusedSubtitle',
              'Installed skills with zero invocations in the selected time window'
            )}
          </p>
        </div>
        <span className="text-xs text-muted-foreground tabular-nums">
          {t('skillStats.unusedCount', '{{total}} unused', {
            total: formatCount(totalUnused, locale)
          })}
        </span>
      </div>

      {totalUnused === 0 ? (
        <p className="rounded-lg border border-dashed border-border/60 py-6 text-center text-xs text-muted-foreground">
          {t('skillStats.unusedEmpty', 'Every installed skill was used in this window.')}
        </p>
      ) : (
        <div className="flex flex-col gap-2">
          {SKILL_SOURCE_GROUPS.map((group) => {
            const entries = unusedByGroup[group]
            if (entries.length === 0) {
              return null
            }
            const isOpen = openGroups[group]
            return (
              <div
                key={group}
                className="overflow-hidden rounded-lg border border-border/60 bg-background/50"
              >
                <button
                  type="button"
                  onClick={() => toggleGroup(group)}
                  aria-expanded={isOpen}
                  className="flex w-full items-center justify-between px-3.5 py-2.5 text-left text-xs font-medium text-foreground transition-colors hover:bg-muted/40"
                >
                  <span className="flex items-center gap-2">
                    {isOpen ? (
                      <ChevronDown className="size-3.5 text-muted-foreground" />
                    ) : (
                      <ChevronRight className="size-3.5 text-muted-foreground" />
                    )}
                    <span>{groupTitle(group, t)}</span>
                  </span>
                  <span className="rounded-full bg-muted px-2 py-0.5 text-[11px] text-muted-foreground tabular-nums">
                    {formatCount(entries.length, locale)}
                  </span>
                </button>

                {isOpen ? (
                  <div className="divide-y divide-border/50 border-t border-border/60">
                    {entries.map((entry) => (
                      <div
                        key={entry.id}
                        className="flex items-center justify-between gap-3 px-3.5 py-2"
                      >
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-xs font-medium text-foreground">
                            {entry.name}
                          </p>
                          {entry.description ? (
                            <p className="truncate text-[11px] text-muted-foreground">
                              {entry.description}
                            </p>
                          ) : null}
                        </div>
                        <Button
                          type="button"
                          variant="ghost"
                          size="xs"
                          onClick={() =>
                            void revealInFileManager(entry.dirPath, LOCAL_EXECUTION_HOST_ID)
                          }
                          className="h-7 shrink-0 gap-1.5 px-2 text-xs text-muted-foreground hover:text-foreground"
                        >
                          <FolderOpen className="size-3.5" />
                          {t('skillStats.revealDirectory', 'Reveal folder')}
                        </Button>
                      </div>
                    ))}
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
