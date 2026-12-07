// Ported from pingdotgg/t3code@34846ca8d66b90e6da7323c447e24c2631e50cf9
// apps/web/src/components/usage/UsageLimits.tsx (MIT, Copyright 2026 T3 Tools Inc.)
import { Fragment, useLayoutEffect, useState } from 'react'
import { Gauge, TrendingDown, TrendingUp } from 'lucide-react'
import { AgentIcon } from '@/components/agent/icons/AgentIcon'
import { MiniMaxIcon, OpenCodeGoIcon } from '@/components/status-bar/accounts/provider-icons'
import { Button } from '@/components/ui/button'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useIntlLocale, useTranslate } from '@/i18n/use-translate'
import { formatLocalizedResetDuration } from '@/components/status-bar/usage/usage-reset-caption'
import { observeResize } from './observeResize'
import {
  paceOf,
  paceRemainingPercent,
  remainingPercent,
  type LimitPace,
  type UsageLimitProviderGroup,
  type UsageLimitWindow
} from './usage-limits'

function paceMeta(pace: LimitPace, t: ReturnType<typeof useTranslate>) {
  switch (pace) {
    case 'ahead':
      return {
        label: t('t3Usage.paceAhead', 'Ahead of pace: spending faster than the window elapses'),
        Icon: TrendingUp
      }
    case 'on':
      return {
        label: t('t3Usage.paceOn', 'On pace with the window'),
        Icon: Gauge
      }
    case 'under':
      return {
        label: t('t3Usage.paceUnder', 'Under pace: headroom left for the rest of the window'),
        Icon: TrendingDown
      }
  }
}

function paceMarkStyles(timeLeft: number | null) {
  if (timeLeft === null) {
    return null
  }
  const at = `clamp(3px, ${timeLeft}%, calc(100% - 3px))`
  const left = `calc(${at} - 3px)`
  const right = `calc(${at} + 3px)`
  const near = '-1px'
  const far = 'calc(100% + 1px)'
  return {
    tick: { left: at },
    gap: {
      clipPath: `polygon(${near} ${near}, ${left} ${near}, ${left} ${far}, ${right} ${far}, ${right} ${near}, ${far} ${near}, ${far} ${far}, ${near} ${far})`
    }
  }
}

function usePaceMark(timeLeft: number | null) {
  const [bar, setBar] = useState<HTMLElement | null>(null)
  const [roomy, setRoomy] = useState(false)
  useLayoutEffect(() => {
    if (!bar) {
      return
    }
    const measure = () => setRoomy(bar.getBoundingClientRect().width >= 6)
    measure()
    return observeResize(bar, measure)
  }, [bar])
  return [setBar, roomy ? paceMarkStyles(timeLeft) : null] as const
}

function LimitProviderIcon({ provider }: { provider: UsageLimitProviderGroup['id'] }) {
  if (provider === 'minimax') {
    return <MiniMaxIcon size={16} />
  }
  if (provider === 'opencode-go') {
    return <OpenCodeGoIcon size={16} />
  }
  return <AgentIcon agent={provider} size={16} />
}

function WindowBar({
  color,
  window,
  now
}: {
  readonly color: string
  readonly window: UsageLimitWindow
  readonly now: number
}) {
  const t = useTranslate()
  const intlLocale = useIntlLocale()
  const remaining = remainingPercent(window)
  const timeLeft = paceRemainingPercent(window, now)
  const [barRef, paceMark] = usePaceMark(timeLeft)
  const resetsIn =
    window.resetsAt != null ? formatLocalizedResetDuration(window.resetsAt, now, intlLocale) : null

  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <div
          ref={barRef}
          role="img"
          aria-label={
            resetsIn
              ? t('t3Usage.limitBarAriaReset', '{{label}}: {{remaining}}% left, resets in {{in}}', {
                  label: window.label,
                  remaining,
                  in: resetsIn
                })
              : t('t3Usage.limitBarAria', '{{label}}: {{remaining}}% left', {
                  label: window.label,
                  remaining
                })
          }
          tabIndex={0}
          className="relative h-6 cursor-default rounded-full outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
        >
          <div className="absolute inset-0" style={paceMark?.gap}>
            <div className="absolute inset-x-0 inset-y-1.5 rounded-full bg-muted" />
            {remaining > 0 ? (
              <div
                className="absolute inset-y-1.5 left-0 rounded-full transition-[width] duration-200"
                style={{ width: `${remaining}%`, backgroundColor: color }}
              />
            ) : null}
          </div>
          {paceMark ? (
            <span
              aria-hidden
              className="absolute inset-y-1 w-0.5 -translate-x-1/2 rounded-full bg-foreground"
              style={paceMark.tick}
            />
          ) : null}
        </div>
      </TooltipTrigger>
      <TooltipContent side="top" sideOffset={6}>
        <div className="flex flex-col gap-0.5 text-xs">
          <span className="font-medium">
            {timeLeft !== null
              ? t(
                  't3Usage.limitTooltipPace',
                  '{{remaining}}% left · {{timeLeft}}% of window left',
                  {
                    remaining,
                    timeLeft
                  }
                )
              : t('t3Usage.limitTooltipLeft', '{{remaining}}% left', { remaining })}
          </span>
          {timeLeft !== null ? (
            <span className="text-muted-foreground">
              {t('t3Usage.limitPaceHint', 'The tick marks where even spending would be.')}
            </span>
          ) : null}
          {resetsIn ? (
            <span className="text-muted-foreground">
              {t('t3Usage.limitResetsIn', 'Resets in {{duration}}', { duration: resetsIn })}
            </span>
          ) : null}
        </div>
      </TooltipContent>
    </Tooltip>
  )
}

export function UsageLimitsPanel({
  groups,
  now,
  onManageProviders
}: {
  readonly groups: readonly UsageLimitProviderGroup[]
  readonly now: number
  readonly onManageProviders?: (providerId?: UsageLimitProviderGroup['id']) => void
}): React.JSX.Element {
  const t = useTranslate()
  const intlLocale = useIntlLocale()

  if (groups.length === 0) {
    return (
      <div
        data-slot="t3-usage-limits-empty"
        className="flex flex-col items-start gap-3 rounded-lg border border-dashed border-border/60 bg-card/30 px-5 py-6"
      >
        <p className="text-sm text-muted-foreground">
          {t(
            't3Usage.limitsEmpty',
            'No active provider rate limits reported yet. Sign in to a provider to monitor live quota windows.'
          )}
        </p>
        {onManageProviders ? (
          <Button type="button" variant="outline" size="sm" onClick={() => onManageProviders()}>
            {t('t3Usage.manageProviders', 'Manage agent providers')}
          </Button>
        ) : null}
      </div>
    )
  }

  return (
    <div data-slot="t3-usage-limits" className="flex flex-col gap-6">
      {groups.map((group) => (
        <section
          key={group.id}
          className="flex flex-col gap-3 rounded-xl border border-border/60 bg-card/30 px-4 py-3.5"
        >
          <div className="flex items-center justify-between gap-3">
            <div className="flex min-w-0 items-center gap-2">
              <span
                aria-hidden
                className="size-2 shrink-0 rounded-full"
                style={{ backgroundColor: group.color }}
              />
              <LimitProviderIcon provider={group.id} />
              <span className="truncate text-sm font-medium text-foreground">{group.label}</span>
              {group.plan ? (
                <span className="rounded bg-muted px-1.5 py-0.5 text-2xs text-muted-foreground">
                  {group.plan}
                </span>
              ) : null}
            </div>
            {onManageProviders ? (
              <Button
                type="button"
                variant="ghost-muted"
                size="xs"
                onClick={() => onManageProviders(group.id)}
              >
                {t('t3Usage.configure', 'Configure')}
              </Button>
            ) : null}
          </div>
          {group.windows.length === 0 ? (
            <p className="text-xs text-muted-foreground">
              {group.error ??
                t('t3Usage.noLimitsForProvider', 'No quota windows reported for this account.')}
            </p>
          ) : (
            <div className="grid grid-cols-[minmax(0,10.5rem)_minmax(0,1fr)_6.5rem] items-center gap-x-4 gap-y-1.5">
              {group.windows.map((window) => {
                const pace = paceOf(window, now)
                const paceInfo = pace ? paceMeta(pace, t) : null
                const resetsIn =
                  window.resetsAt != null
                    ? formatLocalizedResetDuration(window.resetsAt, now, intlLocale)
                    : null
                return (
                  <Fragment key={window.id}>
                    <span className="flex min-w-0 items-center gap-2 text-xs">
                      <span className="truncate text-muted-foreground">{window.label}</span>
                      <span className="ms-auto shrink-0 font-medium text-foreground tabular-nums">
                        {t('t3Usage.percentLeft', '{{remaining}}% left', {
                          remaining: remainingPercent(window)
                        })}
                      </span>
                    </span>
                    <WindowBar color={group.color} window={window} now={now} />
                    <span className="flex items-center gap-2 text-xs whitespace-nowrap text-muted-foreground tabular-nums">
                      {paceInfo ? (
                        <Tooltip>
                          <TooltipTrigger asChild>
                            <span
                              role="img"
                              aria-label={paceInfo.label}
                              className="inline-flex text-muted-foreground"
                            >
                              <paceInfo.Icon className="size-3.5" aria-hidden />
                            </span>
                          </TooltipTrigger>
                          <TooltipContent side="top" sideOffset={4}>
                            {paceInfo.label}
                          </TooltipContent>
                        </Tooltip>
                      ) : null}
                      <span className="ms-auto shrink-0">{resetsIn ?? '—'}</span>
                    </span>
                  </Fragment>
                )
              })}
            </div>
          )}
        </section>
      ))}
    </div>
  )
}
