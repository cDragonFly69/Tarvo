import { environmentCheckGuidance } from './environment-check-guidance'
/**
 * 环境检测面板 —— 功能与 Muyu 的 8 项检测 UI 1:1：
 * 摘要、逐项状态与徽标、原因说明、下一步指引、打开系统设置、一键修复、重新检测。
 */
import { AlertTriangle, CheckCircle2, Loader2, RefreshCw, Wrench } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { useTranslate } from '@/i18n/use-translate'
import type {
  MuyuEnvironmentCheckItem,
  MuyuEnvironmentCheckReport
} from '../../../../shared/muyu/environment-check/environment-check-types'
import {
  guideInterpolation,
  guideKeyFor,
  itemLabelKey,
  itemStatusTone,
  reasonNoteKey,
  routeLabelKey,
  settingsPaneActionKey
} from './environment-check-copy'
import { useMuyuEnvironmentCheck } from './use-muyu-environment-check'

function StatusBadge({ item }: { item: MuyuEnvironmentCheckItem }): React.JSX.Element {
  const t = useTranslate()
  const tone = itemStatusTone(item)
  if (tone === 'ok') {
    return (
      <Badge variant="success">
        <CheckCircle2 aria-hidden />
        {t('muyu.environmentCheck.badge.normal', 'OK')}
      </Badge>
    )
  }
  if (tone === 'warn') {
    return (
      <Badge variant="warning">
        <AlertTriangle aria-hidden />
        {item.mainlandChina
          ? t('muyu.environmentCheck.badge.mainlandChina', 'Mainland China')
          : t('muyu.environmentCheck.badge.mismatch', 'Mismatch')}
      </Badge>
    )
  }
  return (
    <Badge variant="comingSoon">
      {t('muyu.environmentCheck.badge.unavailable', 'Unavailable')}
    </Badge>
  )
}

function itemDetail(
  report: MuyuEnvironmentCheckReport,
  item: MuyuEnvironmentCheckItem,
  t: ReturnType<typeof useTranslate>
): string | null {
  const proxyIp = report.proxyIp
  switch (item.id) {
    case 'proxy-ip':
      if (!proxyIp) {
        return null
      }
      return [proxyIp.ip, proxyIp.countryName ?? proxyIp.countryCode, proxyIp.isp]
        .filter(Boolean)
        .join(' · ')
    case 'timezone':
      return t('muyu.environmentCheck.detail.compare', 'Local: {{local}} · Proxy IP: {{ip}}', {
        local: report.local.timezone ?? t('muyu.environmentCheck.unavailableValue', 'Unavailable'),
        ip: proxyIp?.timezone ?? t('muyu.environmentCheck.unavailableValue', 'Unavailable')
      })
    case 'location-match':
      return t('muyu.environmentCheck.detail.compare', 'Local: {{local}} · Proxy IP: {{ip}}', {
        local:
          report.local.regionCode ?? t('muyu.environmentCheck.unavailableValue', 'Unavailable'),
        ip: proxyIp?.countryCode ?? t('muyu.environmentCheck.unavailableValue', 'Unavailable')
      })
    case 'system-language':
      return t('muyu.environmentCheck.detail.compare', 'Local: {{local}} · Proxy IP: {{ip}}', {
        local:
          report.local.systemLanguage ??
          report.local.systemLocale ??
          t('muyu.environmentCheck.unavailableValue', 'Unavailable'),
        ip: proxyIp?.countryCode ?? t('muyu.environmentCheck.unavailableValue', 'Unavailable')
      })
    case 'ai-connectivity': {
      const endpoints = report.aiConnectivity?.endpoints ?? []
      if (endpoints.length === 0) {
        return null
      }
      const passed = endpoints.filter((endpoint) => endpoint.status === 'reachable').length
      const summary = endpoints
        .map(
          (endpoint) =>
            `${endpoint.label}: ${
              endpoint.status === 'reachable'
                ? t('muyu.environmentCheck.aiStatus.reachable', 'Reachable')
                : endpoint.status === 'region-blocked'
                  ? t('muyu.environmentCheck.aiStatus.regionBlocked', 'Region blocked')
                  : t('muyu.environmentCheck.aiStatus.unreachable', 'Unreachable')
            }`
        )
        .join(' · ')
      return `${t(
        'muyu.environmentCheck.detail.aiAnonymous',
        'Anonymous connectivity probe · no user credentials or account data'
      )} · ${passed}/${endpoints.length} · ${summary}`
    }
    case 'dns-leak': {
      const resolvers = report.dnsLeak?.resolvers ?? []
      if (resolvers.length === 0) {
        return null
      }
      return resolvers
        .slice(0, 4)
        .map(
          (resolver) => `${resolver.ip}${resolver.countryCode ? ` (${resolver.countryCode})` : ''}`
        )
        .join(' · ')
    }
    case 'ip-stability': {
      const stability = report.ipStability
      if (!stability) {
        return null
      }
      return [stability.currentIp, stability.currentCountryCode, `verdict: ${stability.verdict}`]
        .filter(Boolean)
        .join(' · ')
    }
    case 'location-services':
      return report.local.locationServicesState === 'enabled'
        ? t('muyu.environmentCheck.state.enabled', 'Location services are on')
        : report.local.locationServicesState === 'disabled'
          ? t('muyu.environmentCheck.state.disabled', 'Location services are off')
          : t('muyu.environmentCheck.unavailableValue', 'Unavailable')
  }
}

function SummaryBanner({ report }: { report: MuyuEnvironmentCheckReport }): React.JSX.Element {
  const t = useTranslate()
  const unavailable = report.items.filter((item) => item.status === 'unavailable')
  if (report.hasMainlandChinaWarning) {
    return (
      <div className="rounded-md border border-status-warning-border bg-status-warning-background px-3 py-2 text-sm text-status-warning-text">
        <div className="font-medium">
          {t('muyu.environmentCheck.summary.mainlandChinaTitle', 'Mainland China signals detected')}
        </div>
        <div className="mt-1 text-xs">
          {t(
            'muyu.environmentCheck.summary.mainlandChinaBody',
            'Affected items: {{items}}. Mainland China signals in the network or system settings can trigger AI service risk controls.',
            {
              items: report.items
                .filter((item) => item.mainlandChina)
                .map((item) => t(itemLabelKey(item), item.id))
                .join('、')
            }
          )}
        </div>
      </div>
    )
  }
  if (report.hasAnyWarning) {
    return (
      <div className="rounded-md border border-status-warning-border bg-status-warning-background px-3 py-2 text-sm text-status-warning-text">
        <div className="font-medium">
          {t(
            'muyu.environmentCheck.summary.warningTitle',
            'Environment or connectivity problems detected'
          )}
        </div>
        <div className="mt-1 text-xs">
          {t(
            'muyu.environmentCheck.summary.warningBody',
            'Some checks did not pass. Use One-click fix or follow the guidance below.'
          )}
        </div>
      </div>
    )
  }
  if (unavailable.length > 0) {
    return (
      <div className="rounded-md border border-border bg-secondary px-3 py-2 text-sm">
        <div className="font-medium">
          {t('muyu.environmentCheck.summary.partialTitle', 'Some checks could not finish')}
        </div>
        <div className="mt-1 text-xs text-muted-foreground">
          {t(
            'muyu.environmentCheck.summary.partialBody',
            'Some checks returned no result. Follow the guidance below and check again.'
          )}
        </div>
      </div>
    )
  }
  return (
    <div className="rounded-md border border-status-success-border bg-status-success-background px-3 py-2 text-sm text-status-success-text">
      <div className="font-medium">
        {t('muyu.environmentCheck.summary.passTitle', 'All checks passed')}
      </div>
      <div className="mt-1 text-xs">
        {t(
          'muyu.environmentCheck.summary.passBody',
          'No mainland China signals, AI endpoints are reachable, and this computer matches the proxy IP.'
        )}
      </div>
    </div>
  )
}

export type MuyuEnvironmentCheckPanelProps = {
  onClose?: () => void
  extraFooter?: React.ReactNode
}

export function MuyuEnvironmentCheckPanel({
  onClose,
  extraFooter
}: MuyuEnvironmentCheckPanelProps): React.JSX.Element {
  const t = useTranslate()
  const { report, checking, fixing, error, fixResult, check, fix, dismissFixNotice } =
    useMuyuEnvironmentCheck()

  const handleOpenPane = (pane: NonNullable<MuyuEnvironmentCheckItem['settingsPane']>): void => {
    void window.api?.environmentCheck.openSystemPane(pane)
  }

  return (
    <div className="flex min-h-0 flex-col gap-3">
      <header className="space-y-1">
        <h2 className="text-base font-semibold">
          {t('muyu.environmentCheck.title', 'Environment check')}
        </h2>
        <p className="text-xs text-muted-foreground">
          {t(
            'muyu.environmentCheck.description',
            "Checks the proxy IP location, this computer's location services, time zone, region, system language and anonymous AI endpoint connectivity."
          )}
        </p>
        {report ? (
          <p className="text-xs text-muted-foreground">
            {t(routeLabelKey(report.route), report.route.kind, {
              address: report.route.proxyUrl ?? '',
              via: report.route.via ?? ''
            })}
          </p>
        ) : null}
      </header>

      {checking && !report ? (
        <div className="flex items-center gap-2 text-sm text-muted-foreground">
          <Loader2 className="size-4 animate-spin" aria-hidden />
          {t('muyu.environmentCheck.checking', "Checking this computer's environment…")}
        </div>
      ) : null}

      {report ? <SummaryBanner report={report} /> : null}

      <div className="scrollbar-sleek min-h-0 flex-1 space-y-2 overflow-y-auto">
        {(report?.items ?? []).map((item) => {
          const noteKey = reasonNoteKey(item.reason)
          const guideKey = guideKeyFor(item, {
            platform: report?.local.platform ?? '',
            timezone: report?.proxyIp?.timezone ?? null,
            region: report?.proxyIp?.countryCode ?? null,
            language: report?.proxyIp?.languages?.[0] ?? null,
            providers: (report?.aiConnectivity?.endpoints ?? [])
              .filter((endpoint) => endpoint.status !== 'reachable')
              .map((endpoint) => endpoint.label)
              .join('、')
          })
          const detail = report ? itemDetail(report, item, t) : null
          const paneAction = item.settingsPane ? settingsPaneActionKey(item.settingsPane) : null
          return (
            <section key={item.id} className="rounded-md border border-border px-3 py-2">
              <div className="flex items-center justify-between gap-3">
                <span className="text-sm font-medium">{t(itemLabelKey(item), item.id)}</span>
                <div className="flex items-center gap-2">
                  {paneAction ? (
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => item.settingsPane && handleOpenPane(item.settingsPane)}
                    >
                      {t(paneAction, '打开系统设置')}
                    </Button>
                  ) : null}
                  <StatusBadge item={item} />
                </div>
              </div>
              {detail ? (
                <p className="mt-1 text-xs break-words text-muted-foreground">{detail}</p>
              ) : null}
              {noteKey ? (
                <p className="mt-1 text-xs text-status-warning-text">{t(noteKey, item.reason)}</p>
              ) : null}
              {guideKey && report ? (
                <p className="mt-1 text-xs text-muted-foreground">
                  {environmentCheckGuidance(
                    t,
                    guideKey,
                    guideInterpolation({
                      platform: report.local.platform,
                      timezone: report.proxyIp?.timezone ?? null,
                      region: report.proxyIp?.countryCode ?? null,
                      language: report.proxyIp?.languages?.[0] ?? null,
                      providers: (report.aiConnectivity?.endpoints ?? [])
                        .filter((endpoint) => endpoint.status !== 'reachable')
                        .map((endpoint) => endpoint.label)
                        .join('、')
                    })
                  )}
                </p>
              ) : null}
            </section>
          )
        })}
      </div>

      {fixResult?.cancelledByUser ? (
        <div className="rounded-md border border-status-warning-border bg-status-warning-background px-3 py-2 text-xs text-status-warning-text">
          {t(
            'muyu.environmentCheck.fixCancelled',
            'Administrator approval was cancelled, so the time zone was not changed. Use One-click fix again or change it in System Settings.'
          )}
          <button type="button" className="ml-2 underline" onClick={dismissFixNotice}>
            {t('muyu.environmentCheck.modal.close', 'Close')}
          </button>
        </div>
      ) : null}
      {fixResult?.requiresLogoutOrRestart ? (
        <div className="rounded-md border border-border bg-secondary px-3 py-2 text-xs text-muted-foreground">
          {t(
            'muyu.environmentCheck.restartHint',
            'The preferred system language changed; other apps pick it up the next time they open.'
          )}
        </div>
      ) : null}
      {error ? <p className="text-xs text-destructive">{error}</p> : null}

      <footer className="flex items-center justify-between gap-2 border-t border-border pt-2">
        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" disabled={checking} onClick={check}>
            <RefreshCw className={checking ? 'animate-spin' : undefined} aria-hidden />
            {t('muyu.environmentCheck.recheck', 'Check again')}
          </Button>
          <Button
            size="sm"
            disabled={fixing || checking || !report?.hasAutoFixableItems}
            onClick={fix}
          >
            {fixing ? <Loader2 className="animate-spin" aria-hidden /> : <Wrench aria-hidden />}
            {fixing
              ? t('muyu.environmentCheck.fixing', 'Fixing…')
              : t('muyu.environmentCheck.oneClickFix', 'One-click fix')}
          </Button>
        </div>
        <div className="flex items-center gap-2">
          {extraFooter}
          {onClose ? (
            <Button variant="ghost" size="sm" onClick={onClose}>
              {t('muyu.environmentCheck.modal.close', 'Close')}
            </Button>
          ) : null}
        </div>
      </footer>
    </div>
  )
}
