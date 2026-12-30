import React, { useMemo, useState } from 'react'
import { ArrowRight, Clock, Settings2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue
} from '@/components/ui/select'
import { formatResetsInCaption } from '@/components/status-bar/usage/usage-reset-caption'
import { useIntlLocale, useTranslate } from '@/i18n/use-translate'
import { Toggle, ToggleGroup } from '../t3-code/UsageToggleGroup'
import {
  paceRemainingPercent,
  remainingPercent,
  type UsageLimitProviderGroup
} from '../t3-code/usage-limits'
import type { UsageProviderId } from '../usage-overview-types'
import { QuotaProviderGlyph } from './UsageQuotaHeroTile'

type QuotaDisplayMode = 'left' | 'used'
type QuotaSortMode = 'risk' | 'reset' | 'name'

const SEG_PILL =
  'h-6.5 rounded-md px-2.5 text-xs font-medium data-[state=on]:bg-background data-[state=on]:text-foreground data-[state=on]:shadow-xs sm:text-xs'

function toUsageAgent(id: UsageLimitProviderGroup['id']): UsageProviderId | null {
  if (id === 'claude' || id === 'codex' || id === 'antigravity' || id === 'muse') {
    return id
  }
  if (id === 'opencode-go') {
    return 'opencode'
  }
  return null
}

export function UsageQuotaTabView({
  groups,
  now,
  onManageAccounts,
  onInspectProviderUsage
}: {
  groups: readonly UsageLimitProviderGroup[]
  now: number
  onManageAccounts: (providerId?: UsageLimitProviderGroup['id']) => void
  onInspectProviderUsage: (agent: UsageProviderId) => void
}): React.JSX.Element {
  const t = useTranslate()
  const locale = useIntlLocale()
  const [mode, setMode] = useState<QuotaDisplayMode>('left')
  const [sortBy, setSortBy] = useState<QuotaSortMode>('risk')

  const sortedGroups = useMemo(() => {
    const tightest = (g: UsageLimitProviderGroup) =>
      g.windows.reduce((min, w) => Math.min(min, remainingPercent(w)), 100)
    const soonest = (g: UsageLimitProviderGroup) =>
      g.windows.reduce<number>(
        (min, w) => (w.resetsAt != null && w.resetsAt > now ? Math.min(min, w.resetsAt) : min),
        Number.MAX_SAFE_INTEGER
      )
    return [...groups].sort((a, b) => {
      if (sortBy === 'name') {
        return a.label.localeCompare(b.label)
      }
      if (sortBy === 'reset') {
        return soonest(a) - soonest(b) || tightest(a) - tightest(b)
      }
      return tightest(a) - tightest(b) || soonest(a) - soonest(b)
    })
  }, [groups, now, sortBy])

  return (
    <div className="flex flex-col gap-3" data-kettu-quota-panel="">
      <div className="flex flex-wrap items-center gap-2.5">
        <ToggleGroup
          aria-label={t('kettuUsage.quota.viewMode', 'Display mode')}
          className="rounded-lg bg-muted/65 p-0.5"
          value={[mode]}
          onValueChange={(next) => {
            const v = next[0]
            if (v === 'left' || v === 'used') {
              setMode(v)
            }
          }}
        >
          <Toggle value="left" className={SEG_PILL}>
            {t('kettuUsage.quota.modeLeft', 'Remaining')}
          </Toggle>
          <Toggle value="used" className={SEG_PILL}>
            {t('kettuUsage.quota.modeUsed', 'Used')}
          </Toggle>
        </ToggleGroup>

        <Select
          value={sortBy}
          onValueChange={(v) => {
            if (v === 'risk' || v === 'reset' || v === 'name') {
              setSortBy(v)
            }
          }}
        >
          <SelectTrigger
            size="xs"
            className="min-w-32"
            aria-label={t('kettuUsage.quota.sortLabel', 'Sort by')}
          >
            <SelectValue />
          </SelectTrigger>
          <SelectContent align="start" position="popper">
            <SelectItem value="risk">{t('kettuUsage.quota.sortRisk', 'Highest risk')}</SelectItem>
            <SelectItem value="reset">{t('kettuUsage.quota.sortReset', 'Next reset')}</SelectItem>
            <SelectItem value="name">{t('kettuUsage.quota.sortName', 'Account name')}</SelectItem>
          </SelectContent>
        </Select>

        <span className="hidden text-xs text-muted-foreground sm:inline">
          {t('kettuUsage.quota.tickHint', 'Vertical tick shows elapsed window time')}
        </span>

        <Button
          type="button"
          variant="outline"
          size="toolbar"
          className="ml-auto h-7"
          onClick={() => onManageAccounts()}
        >
          <Settings2 className="size-3.5" aria-hidden="true" />
          {t('kettuUsage.quota.manageAccounts', 'Manage accounts')}
        </Button>
      </div>

      {sortedGroups.length === 0 ? (
        <div className="tavro-u-card flex flex-col items-center gap-3 px-6 py-12 text-center">
          <p className="text-sm font-medium text-foreground">
            {t('kettuUsage.quota.emptyTitle', 'No subscription accounts connected')}
          </p>
          <p className="max-w-md text-xs text-muted-foreground">
            {t(
              'kettuUsage.quota.emptyDescription',
              'Sign in with Claude, Codex, or Antigravity subscriptions to monitor 5-hour and 7-day quota windows. API key providers are pay-as-you-go and appear in Usage stats.'
            )}
          </p>
          <Button type="button" variant="outline" size="sm" onClick={() => onManageAccounts()}>
            {t('kettuUsage.quota.openSettings', 'Open Settings › Accounts')}
          </Button>
        </div>
      ) : (
        <div className="grid gap-3 md:grid-cols-2">
          {sortedGroups.map((group) => {
            const usageAgent = toUsageAgent(group.id)
            const nextResetAt = group.windows.reduce<number | null>((soonest, win) => {
              if (win.resetsAt == null || win.resetsAt <= now) {
                return soonest
              }
              return soonest === null || win.resetsAt < soonest ? win.resetsAt : soonest
            }, null)
            const nextResetCaption =
              nextResetAt != null ? formatResetsInCaption(nextResetAt, now, locale, t) : null
            return (
              <article
                key={group.id}
                data-kettu-quota-card={group.id}
                className="group/qcard flex flex-col gap-3.5 rounded-[14px] border border-border/60 bg-card px-4 py-3.5 transition-colors hover:border-border"
              >
                <div className="flex min-h-6 flex-wrap items-center gap-2">
                  <QuotaProviderGlyph id={group.id} />
                  <span className="truncate text-[13.5px] font-medium text-foreground">
                    {group.label}
                  </span>
                  {group.plan ? (
                    <span className="rounded bg-muted px-1.5 py-0.5 text-[11px] font-medium text-muted-foreground">
                      {group.plan}
                    </span>
                  ) : null}
                  {nextResetCaption ? (
                    <span
                      data-kettu-quota-next-reset=""
                      className="inline-flex items-center gap-1 rounded-full bg-muted/75 px-2 py-0.5 text-[11px] text-muted-foreground tabular-nums"
                    >
                      <Clock className="size-3 shrink-0" aria-hidden="true" />
                      <span>{nextResetCaption}</span>
                    </span>
                  ) : null}
                  {usageAgent ? (
                    <button
                      type="button"
                      onClick={() => onInspectProviderUsage(usageAgent)}
                      className="ml-auto inline-flex h-6 items-center gap-1 rounded-md bg-muted/80 px-2 text-xs text-foreground opacity-0 transition-opacity hover:bg-muted focus-visible:opacity-100 group-hover/qcard:opacity-100"
                    >
                      <span>{t('kettuUsage.quota.viewAccountUsage', 'View usage')}</span>
                      <ArrowRight className="size-3" aria-hidden="true" />
                    </button>
                  ) : null}
                </div>

                <div className="grid grid-cols-[minmax(88px,148px)_minmax(0,1fr)_38px_124px] items-center gap-x-3 gap-y-2 text-xs tabular-nums">
                  {group.windows.map((win) => {
                    const leftPct = remainingPercent(win)
                    const shownPct = mode === 'left' ? leftPct : Math.max(0, 100 - leftPct)
                    const timeLeft = paceRemainingPercent(win, now)
                    const tickLeft =
                      timeLeft !== null ? (mode === 'left' ? timeLeft : 100 - timeLeft) : null
                    const toneColor =
                      leftPct <= 5
                        ? 'var(--kettu-bad)'
                        : leftPct <= 20
                          ? 'var(--kettu-warn)'
                          : group.color
                    const resetText =
                      win.resetsAt != null
                        ? (formatResetsInCaption(win.resetsAt, now, locale, t) ?? '')
                        : ''
                    return (
                      <React.Fragment key={win.id}>
                        <span className="truncate text-muted-foreground" title={win.label}>
                          {win.label}
                        </span>
                        <span className="relative flex h-3 items-center">
                          <span className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
                            <span
                              className="block h-full rounded-full transition-[width] duration-200"
                              style={{ width: `${shownPct}%`, backgroundColor: toneColor }}
                            />
                          </span>
                          {tickLeft !== null ? (
                            <i
                              aria-hidden="true"
                              className="pointer-events-none absolute top-0 bottom-0 w-0.5 -translate-x-1/2 rounded-full bg-foreground/65"
                              style={{ left: `clamp(2px, ${tickLeft}%, calc(100% - 2px))` }}
                            />
                          ) : null}
                        </span>
                        <b className="text-right font-medium text-foreground">{shownPct}%</b>
                        <span
                          data-kettu-quota-window-reset=""
                          className="truncate text-right text-[11px] text-muted-foreground"
                          title={resetText || undefined}
                        >
                          {resetText}
                        </span>
                      </React.Fragment>
                    )
                  })}
                </div>
              </article>
            )
          })}
        </div>
      )}
    </div>
  )
}
