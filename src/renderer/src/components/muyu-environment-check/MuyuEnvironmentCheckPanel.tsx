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
        {t('muyu.environmentCheck.badge.normal', '正常')}
      </Badge>
    )
  }
  if (tone === 'warn') {
    return (
      <Badge variant="warning">
        <AlertTriangle aria-hidden />
        {item.mainlandChina
          ? t('muyu.environmentCheck.badge.mainlandChina', '中国大陆告警')
          : t('muyu.environmentCheck.badge.mismatch', '不一致')}
      </Badge>
    )
  }
  return (
    <Badge variant="comingSoon">{t('muyu.environmentCheck.badge.unavailable', '无法获取')}</Badge>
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
      return t('muyu.environmentCheck.detail.compare', '本机：{{local}} · 代理 IP：{{ip}}', {
        local: report.local.timezone ?? t('muyu.environmentCheck.unavailableValue', '无法获取'),
        ip: proxyIp?.timezone ?? t('muyu.environmentCheck.unavailableValue', '无法获取')
      })
    case 'location-match':
      return t('muyu.environmentCheck.detail.compare', '本机：{{local}} · 代理 IP：{{ip}}', {
        local: report.local.regionCode ?? t('muyu.environmentCheck.unavailableValue', '无法获取'),
        ip: proxyIp?.countryCode ?? t('muyu.environmentCheck.unavailableValue', '无法获取')
      })
    case 'system-language':
      return t('muyu.environmentCheck.detail.compare', '本机：{{local}} · 代理 IP：{{ip}}', {
        local:
          report.local.systemLanguage ??
          report.local.systemLocale ??
          t('muyu.environmentCheck.unavailableValue', '无法获取'),
        ip: proxyIp?.countryCode ?? t('muyu.environmentCheck.unavailableValue', '无法获取')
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
                ? t('muyu.environmentCheck.aiStatus.reachable', '正常')
                : endpoint.status === 'region-blocked'
                  ? t('muyu.environmentCheck.aiStatus.regionBlocked', '地区受限')
                  : t('muyu.environmentCheck.aiStatus.unreachable', '不可达')
            }`
        )
        .join(' · ')
      return `${t(
        'muyu.environmentCheck.detail.aiAnonymous',
        '匿名连通性探测 · 不携带任何用户凭证或账号信息'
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
        ? t('muyu.environmentCheck.state.enabled', '本机已开启定位服务')
        : report.local.locationServicesState === 'disabled'
          ? t('muyu.environmentCheck.state.disabled', '本机已关闭定位服务')
          : t('muyu.environmentCheck.unavailableValue', '无法获取')
  }
}

function SummaryBanner({ report }: { report: MuyuEnvironmentCheckReport }): React.JSX.Element {
  const t = useTranslate()
  const unavailable = report.items.filter((item) => item.status === 'unavailable')
  if (report.hasMainlandChinaWarning) {
    return (
      <div className="rounded-md border border-status-warning-border bg-status-warning-background px-3 py-2 text-sm text-status-warning-text">
        <div className="font-medium">
          {t('muyu.environmentCheck.summary.mainlandChinaTitle', '检测到中国大陆信息')}
        </div>
        <div className="mt-1 text-xs">
          {t(
            'muyu.environmentCheck.summary.mainlandChinaBody',
            '涉及项目：{{items}}。网络或系统设置中出现中国大陆信息可能触发 AI 服务风控。',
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
          {t('muyu.environmentCheck.summary.warningTitle', '检测到环境或连通性异常')}
        </div>
        <div className="mt-1 text-xs">
          {t(
            'muyu.environmentCheck.summary.warningBody',
            '部分检测项未通过，请点击“一键修复”或按下方指引调整。'
          )}
        </div>
      </div>
    )
  }
  if (unavailable.length > 0) {
    return (
      <div className="rounded-md border border-border bg-secondary px-3 py-2 text-sm">
        <div className="font-medium">
          {t('muyu.environmentCheck.summary.partialTitle', '部分检测项未能完成')}
        </div>
        <div className="mt-1 text-xs text-muted-foreground">
          {t(
            'muyu.environmentCheck.summary.partialBody',
            '部分项目无法获取检测结果，请按下方指引检查后重新检测。'
          )}
        </div>
      </div>
    )
  }
  return (
    <div className="rounded-md border border-status-success-border bg-status-success-background px-3 py-2 text-sm text-status-success-text">
      <div className="font-medium">
        {t('muyu.environmentCheck.summary.passTitle', '全部检测通过')}
      </div>
      <div className="mt-1 text-xs">
        {t(
          'muyu.environmentCheck.summary.passBody',
          '未发现中国大陆信息，AI 接口连通正常，且本机设置与代理 IP 一致。'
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
        <h2 className="text-base font-semibold">{t('muyu.environmentCheck.title', '环境检测')}</h2>
        <p className="text-xs text-muted-foreground">
          {t(
            'muyu.environmentCheck.description',
            '检测代理 IP 所在地、电脑定位服务、时区、电脑位置信息、系统语言与匿名 AI 接口连通性。'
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
          {t('muyu.environmentCheck.checking', '正在检测本机环境…')}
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
                  {t(
                    `muyu.environmentCheck.guide.${guideKey}`,
                    '',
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
            '已取消管理员授权，未能自动修改系统时区。请再次点击“一键修复”或前往系统设置手动修改。'
          )}
          <button type="button" className="ml-2 underline" onClick={dismissFixNotice}>
            {t('muyu.environmentCheck.modal.close', '关闭')}
          </button>
        </div>
      ) : null}
      {fixResult?.requiresLogoutOrRestart ? (
        <div className="rounded-md border border-border bg-secondary px-3 py-2 text-xs text-muted-foreground">
          {t(
            'muyu.environmentCheck.restartHint',
            '系统首选语言已更新，电脑上其他应用将在下次打开时生效。'
          )}
        </div>
      ) : null}
      {error ? <p className="text-xs text-destructive">{error}</p> : null}

      <footer className="flex items-center justify-between gap-2 border-t border-border pt-2">
        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" disabled={checking} onClick={check}>
            <RefreshCw className={checking ? 'animate-spin' : undefined} aria-hidden />
            {t('muyu.environmentCheck.recheck', '重新检测')}
          </Button>
          <Button
            size="sm"
            disabled={fixing || checking || !report?.hasAutoFixableItems}
            onClick={fix}
          >
            {fixing ? <Loader2 className="animate-spin" aria-hidden /> : <Wrench aria-hidden />}
            {fixing
              ? t('muyu.environmentCheck.fixing', '正在修复…')
              : t('muyu.environmentCheck.oneClickFix', '一键修复')}
          </Button>
        </div>
        <div className="flex items-center gap-2">
          {extraFooter}
          {onClose ? (
            <Button variant="ghost" size="sm" onClick={onClose}>
              {t('muyu.environmentCheck.modal.close', '关闭')}
            </Button>
          ) : null}
        </div>
      </footer>
    </div>
  )
}
