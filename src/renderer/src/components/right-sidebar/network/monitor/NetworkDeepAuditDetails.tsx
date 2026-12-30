import { Check, CheckCircle2, Copy, Info } from 'lucide-react'
import { useState } from 'react'
import type {
  NetworkDeepAuditItem,
  NetworkDeepAuditOptimizeResult,
  NetworkDeepAuditReport
} from '../../../../../../shared/security/network-deep-audit-types'
import { useTranslate } from '@/i18n/use-translate'
import { cn } from '@/lib/class-names'
import { platformLabel, tcpOsLabel } from './network-deep-audit-copy'

function CopyCommandChip({ command }: { command: string }): React.JSX.Element {
  const t = useTranslate()
  const [copied, setCopied] = useState(false)
  const handleCopy = (): void => {
    void navigator.clipboard?.writeText(command).then(() => {
      setCopied(true)
      setTimeout(() => setCopied(false), 1800)
    })
  }
  return (
    <div className="mt-1.5 flex items-center justify-between gap-2 rounded bg-background/80 px-2 py-1 font-mono text-[10.5px] text-foreground">
      <code className="min-w-0 truncate">{command}</code>
      <button
        type="button"
        onClick={handleCopy}
        data-deep-audit-copy-cmd=""
        aria-label={t('components.rightSidebar.network.deepAuditCopyCommand', 'Copy command')}
        className="inline-flex shrink-0 items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-sans text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
      >
        {copied ? <Check size={11} aria-hidden /> : <Copy size={11} aria-hidden />}
        <span>
          {copied
            ? t('components.rightSidebar.network.deepAuditCopied', 'Copied')
            : t('components.rightSidebar.network.deepAuditCopy', 'Copy')}
        </span>
      </button>
    </div>
  )
}

export function NetworkDeepAuditOptimizeNotice({
  result
}: {
  result: NetworkDeepAuditOptimizeResult
}): React.JSX.Element {
  const t = useTranslate()
  return (
    <div
      data-network-deep-audit-optimize-result=""
      className="space-y-1.5 rounded-[8px] border border-border/70 bg-background/60 px-3 py-2 text-[11px]"
    >
      {result.applied.length > 0 ? (
        <ul className="space-y-1">
          {result.applied.map((step) => (
            <li
              key={`${step.action}-${step.detail}`}
              className="flex items-start gap-1.5 text-foreground"
            >
              <CheckCircle2
                size={12}
                className={cn(
                  'mt-0.5 shrink-0',
                  step.ok ? 'text-[var(--network-status-ok-text)]' : 'text-destructive'
                )}
                aria-hidden
              />
              <span className="min-w-0 leading-4">{step.detail}</span>
            </li>
          ))}
        </ul>
      ) : (
        <div className="flex items-start gap-1.5 text-muted-foreground">
          <Info size={12} className="mt-0.5 shrink-0" aria-hidden />
          <span>
            {t(
              'components.rightSidebar.network.deepAuditNoAutoChanges',
              'All auto-configurable protections and node locks are already optimal.'
            )}
          </span>
        </div>
      )}
      {result.requiresRestartForQuic && (
        <p className="text-[10.5px] leading-4 text-[var(--network-warn-text)]">
          {t(
            'components.rightSidebar.network.deepAuditRestartQuicHint',
            'Strict proxy is now active. Restart Tavro once to apply low-level Chromium QUIC disable flags.'
          )}
        </p>
      )}
    </div>
  )
}

export function NetworkDeepAuditItemBody({
  item,
  report
}: {
  item: NetworkDeepAuditItem
  report: NetworkDeepAuditReport
}): React.JSX.Element {
  const t = useTranslate()
  const formatMs = (value: number | null): string =>
    value !== null
      ? t('components.rightSidebar.network.milliseconds', '{{value}} ms', { value })
      : '—'

  if (item.id === 'multi-endpoint') {
    return (
      <div className="space-y-1.5 pt-1.5 text-[11px]" data-deep-audit-body="multi-endpoint">
        <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1">
          {report.endpoints.map((ep) => {
            const meta = [
              ep.ip ||
                t('components.rightSidebar.network.deepAuditUnreachableShort', 'Unreachable'),
              ep.countryName || ep.countryCode,
              ep.colo
            ]
              .filter(Boolean)
              .join(' · ')
            return (
              <div key={ep.id} className="contents">
                <dt className="shrink-0 text-muted-foreground">{ep.label}</dt>
                <dd className="min-w-0 truncate text-right font-mono tabular-nums text-foreground">
                  {meta}
                </dd>
              </div>
            )
          })}
        </dl>
        {report.primaryAsn && (
          <p className="text-[10.5px] text-muted-foreground">
            {report.primaryAsn}
            {report.primaryOrg ? ` · ${report.primaryOrg}` : ''}
          </p>
        )}
      </div>
    )
  }

  if (item.id === 'ipv6-egress') {
    return (
      <div className="space-y-1 pt-1.5 text-[11px]" data-deep-audit-body="ipv6-egress">
        <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1">
          <dt className="shrink-0 text-muted-foreground">
            {t('components.rightSidebar.network.deepAuditIpv6EchoLabel', 'IPv6 echo')}
          </dt>
          <dd className="min-w-0 break-all text-right font-mono text-foreground">
            {report.ipv6.reachable
              ? report.ipv6.ip || t('components.rightSidebar.network.deepAuditIpv6Fallback', 'IPv6')
              : t('components.rightSidebar.network.deepAuditIpv6NotReached', 'Unreachable (safe)')}
          </dd>
          <dt className="shrink-0 text-muted-foreground">
            {t('components.rightSidebar.network.deepAuditIpv6NicLabel', 'Local public IPv6')}
          </dt>
          <dd className="min-w-0 truncate text-right font-mono text-foreground">
            {report.ipv6.localPublicAddresses[0] ??
              t('components.rightSidebar.network.detailNone', 'None')}
          </dd>
        </dl>
        {item.manualCommand && <CopyCommandChip command={item.manualCommand} />}
      </div>
    )
  }

  if (item.id === 'proxy-headers') {
    return (
      <dl
        className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1 pt-1.5 text-[11px]"
        data-deep-audit-body="proxy-headers"
      >
        <dt className="shrink-0 text-muted-foreground">
          {t('components.rightSidebar.network.deepAuditHeaderVia', 'Via')}
        </dt>
        <dd className="min-w-0 break-all text-right font-mono text-foreground">
          {report.proxyHeaders.via ?? '—'}
        </dd>
        <dt className="shrink-0 text-muted-foreground">
          {t('components.rightSidebar.network.deepAuditHeaderForwarded', 'Forwarded')}
        </dt>
        <dd className="min-w-0 break-all text-right font-mono text-foreground">
          {report.proxyHeaders.forwarded ?? '—'}
        </dd>
        <dt className="shrink-0 text-muted-foreground">
          {t('components.rightSidebar.network.deepAuditHeaderXff', 'X-Forwarded-For')}
        </dt>
        <dd className="min-w-0 break-all text-right font-mono text-foreground">
          {report.proxyHeaders.xForwardedFor ?? '—'}
        </dd>
      </dl>
    )
  }

  if (item.id === 'tcp-stack') {
    const { tcpStack } = report
    const ttlDisplay =
      tcpStack.ttl !== null && tcpStack.initialTtl !== null && tcpStack.hops !== null
        ? `${tcpStack.ttl} (${tcpStack.initialTtl} − ${tcpStack.hops})`
        : tcpStack.ttl !== null
          ? String(tcpStack.ttl)
          : '—'
    const mssDisplay =
      tcpStack.mss !== null && tcpStack.mtu !== null
        ? `${tcpStack.mss} / ${tcpStack.mtu}`
        : tcpStack.mss !== null
          ? String(tcpStack.mss)
          : '—'
    return (
      <div className="space-y-1.5 pt-1.5 text-[11px]" data-deep-audit-body="tcp-stack">
        <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1">
          <dt className="shrink-0 text-muted-foreground">
            {t('components.rightSidebar.network.deepAuditTcpSynOs', 'SYN OS')}
          </dt>
          <dd className="min-w-0 text-right font-mono text-foreground">
            {tcpOsLabel(tcpStack.synOs, t)}
          </dd>
          <dt className="shrink-0 text-muted-foreground">
            {t('components.rightSidebar.network.deepAuditLabelTtl', 'TTL')}
          </dt>
          <dd className="min-w-0 text-right font-mono tabular-nums text-foreground">
            {ttlDisplay}
          </dd>
          <dt className="shrink-0 text-muted-foreground">
            {t('components.rightSidebar.network.deepAuditLabelMssMtu', 'MSS / MTU')}
          </dt>
          <dd className="min-w-0 text-right font-mono tabular-nums text-foreground">
            {mssDisplay}
          </dd>
          <dt className="shrink-0 text-muted-foreground">
            {t('components.rightSidebar.network.deepAuditLabelJa4t', 'JA4T')}
          </dt>
          <dd className="min-w-0 break-all text-right font-mono tabular-nums text-foreground">
            {tcpStack.ja4t ?? '—'}
          </dd>
        </dl>
        {tcpStack.isWindowsRelay && (
          <p className="rounded bg-background/70 px-2 py-1.5 text-[10.5px] leading-4 text-[var(--network-warn-text)]">
            {t(
              'components.rightSidebar.network.deepAuditTcpWindowsAdvice',
              'Windows TTL (128) often indicates a shared residential relay host that drops mid-session. Optimize to switch to a stable node or use a Layer-3 VPN.'
            )}
          </p>
        )}
        {!tcpStack.isWindowsRelay && tcpStack.osMismatch && (
          <p className="rounded bg-background/70 px-2 py-1.5 text-[10.5px] leading-4 text-muted-foreground">
            {t(
              'components.rightSidebar.network.deepAuditTcpProxyAdvice',
              'TCP stack is {{synOs}} while this device is {{localOs}}. This is inherent to SOCKS5/HTTP/VLESS/Trojan proxies (including TUN). To preserve your native TCP stack, switch to a Layer-3 VPN such as WireGuard or OpenVPN.',
              {
                synOs: tcpOsLabel(tcpStack.synOs, t),
                localOs: platformLabel(report.localPlatform, t)
              }
            )}
          </p>
        )}
      </div>
    )
  }

  if (item.id === 'latency-gap') {
    const { latencyGap } = report
    return (
      <div className="space-y-1.5 pt-1.5 text-[11px]" data-deep-audit-body="latency-gap">
        <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1">
          <dt className="shrink-0 text-muted-foreground">
            {t('components.rightSidebar.network.deepAuditClientRtt', 'Client RTT')}
          </dt>
          <dd className="min-w-0 text-right font-mono tabular-nums text-foreground">
            {formatMs(latencyGap.clientRttMs)}
          </dd>
          <dt className="shrink-0 text-muted-foreground">
            {t('components.rightSidebar.network.deepAuditObserverRtt', 'Observer RTT')}
          </dt>
          <dd className="min-w-0 text-right font-mono tabular-nums text-foreground">
            {formatMs(latencyGap.observerRttMs)}
          </dd>
          <dt className="shrink-0 text-muted-foreground">
            {t('components.rightSidebar.network.deepAuditRelayGap', 'Relay overhead')}
          </dt>
          <dd className="min-w-0 text-right font-mono tabular-nums text-foreground">
            {formatMs(latencyGap.gapMs)}
          </dd>
        </dl>
        {latencyGap.highRelayOverhead && (
          <p className="rounded bg-background/70 px-2 py-1.5 text-[10.5px] leading-4 text-[var(--network-warn-text)]">
            {t(
              'components.rightSidebar.network.deepAuditLatencyHighAdvice',
              'High relay overhead suggests extra hops or a congested transit node. One-click optimize can benchmark and pin a faster node when a proxy controller is connected.'
            )}
          </p>
        )}
      </div>
    )
  }

  if (item.id === 'ai-platforms') {
    return (
      <dl
        className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1 pt-1.5 text-[11px]"
        data-deep-audit-body="ai-platforms"
      >
        {report.aiPlatforms.map((platform) => {
          const val = platform.reachable
            ? [platform.ip, platform.countryName || platform.countryCode, platform.colo]
                .filter(Boolean)
                .join(' · ')
            : t('components.rightSidebar.network.deepAuditUnreachableShort', 'Unreachable')
          const bad =
            platform.restrictedRegion || (platform.reachable && !platform.consistentWithPrimary)
          return (
            <div key={platform.host} className="contents">
              <dt className="shrink-0 font-mono text-[10.5px] text-muted-foreground">
                {platform.label}
              </dt>
              <dd
                className={cn(
                  'min-w-0 truncate text-right font-mono tabular-nums',
                  bad
                    ? 'text-destructive'
                    : platform.reachable
                      ? 'text-foreground'
                      : 'text-muted-foreground'
                )}
              >
                {val}
              </dd>
            </div>
          )
        })}
      </dl>
    )
  }

  const { quicUdp } = report
  return (
    <dl
      className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1 pt-1.5 text-[11px]"
      data-deep-audit-body="quic-udp"
    >
      <dt className="shrink-0 text-muted-foreground">
        {t('components.rightSidebar.network.deepAuditQuicHttp3', 'HTTP/3 (QUIC)')}
      </dt>
      <dd className="min-w-0 text-right text-foreground">
        {quicUdp.http3Observed
          ? t('components.rightSidebar.network.deepAuditQuicObserved', 'Used')
          : t('components.rightSidebar.network.deepAuditQuicNotUsed', 'Not used')}
      </dd>
      <dt className="shrink-0 text-muted-foreground">
        {t('components.rightSidebar.network.deepAuditQuicAppGuard', 'App QUIC/UDP lock')}
      </dt>
      <dd className="min-w-0 text-right text-foreground">
        {quicUdp.quicDisabledInApp && quicUdp.webrtcNonProxiedUdpDisabled
          ? t('components.rightSidebar.network.statusNormal', 'Normal')
          : t('components.rightSidebar.network.deepAuditInactive', 'Inactive')}
      </dd>
      <dt className="shrink-0 text-muted-foreground">
        {t('components.rightSidebar.network.deepAuditUdpSource', 'UDP source')}
      </dt>
      <dd
        className={cn(
          'min-w-0 truncate text-right font-mono tabular-nums',
          quicUdp.udpBypassLeak ? 'text-destructive' : 'text-foreground'
        )}
      >
        {quicUdp.udpSourceIp ?? '—'}
      </dd>
      <dt className="shrink-0 text-muted-foreground">
        {t('components.rightSidebar.network.deepAuditTcpSource', 'TCP source')}
      </dt>
      <dd className="min-w-0 truncate text-right font-mono tabular-nums text-foreground">
        {quicUdp.tcpSourceIp ?? '—'}
      </dd>
    </dl>
  )
}
