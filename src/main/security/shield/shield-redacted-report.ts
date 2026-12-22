import type {
  ShieldHealthSnapshot,
  ShieldRedactedReport,
  ShieldSettings
} from '../../../shared/security/shield-types'

export type ShieldBlockedEvent = {
  at: number
  reason: string
}

export function redactShieldText(input: string): string {
  return (
    input
      // Redact email local parts while keeping first char and domain for diagnostics.
      .replace(/([a-zA-Z0-9._%+-])[a-zA-Z0-9._%+-]*@([a-zA-Z0-9.-]+\.[a-zA-Z]{2,})/g, '$1***@$2')
      // Redact macOS / Linux / Windows home username segments.
      .replace(/\/Users\/[^/\s"'`]+/g, '/Users/<redacted>')
      .replace(/\/home\/[^/\s"'`]+/g, '/home/<redacted>')
      .replace(/([A-Za-z]:\\Users\\)[^\\\s"'`]+/g, '$1<redacted>')
      // Redact URL credentials if any appear in error strings.
      .replace(/([a-zA-Z0-9+.-]+:\/\/)([^:\s/@]+):([^@\s/]+)@/g, '$1$2:********@')
  )
}

export function buildRedactedShieldReport(params: {
  settings: ShieldSettings
  latestHealth: ShieldHealthSnapshot | null
  blockedEvents: readonly ShieldBlockedEvent[]
  seatbeltAvailable: boolean
}): ShieldRedactedReport {
  const { settings, latestHealth, blockedEvents, seatbeltAvailable } = params
  const generatedAt = new Date().toISOString()

  const nodeLines =
    settings.nodes.length === 0
      ? ['- (无已配置代理节点)']
      : settings.nodes.map(
          (n) =>
            `- ${n.name} (${n.id}): ${n.protocol}://${n.host}:${n.port}` +
            `${n.regionLabel ? ` [${n.regionLabel}]` : ''}` +
            `${n.timezone ? ` TZ=${n.timezone}` : ''}` +
            `${n.password ? ' (auth=configured)' : ''}`
        )

  const bindingLines =
    settings.bindings.length === 0
      ? ['- (无账号绑定)']
      : settings.bindings.map(
          (b) =>
            `- ${b.agent} / ${redactShieldText(b.accountKey)} -> node=${b.nodeId}` +
            `${b.trustedCountry ? ` trusted=${b.trustedCountry}` : ''}` +
            `${b.trustedExitIp ? ` (${b.trustedExitIp})` : ''}`
        )

  const blockedLines =
    blockedEvents.length === 0
      ? ['- (无近期阻断记录)']
      : blockedEvents.map((e) => `- ${new Date(e.at).toISOString()}: ${redactShieldText(e.reason)}`)

  const healthSection = latestHealth
    ? [
        `- 探测时间: ${new Date(latestHealth.probedAt).toISOString()}`,
        `- 出口 IP: ${latestHealth.exitIp ?? 'N/A'} (${latestHealth.country ?? 'N/A'})`,
        `- 时区: ${latestHealth.timezone ?? 'N/A'}`,
        `- DNS 泄漏: ${latestHealth.dnsLeak ? 'YES' : 'NO'}`,
        `- IPv6 泄漏: ${latestHealth.ipv6Leak ? 'YES' : 'NO'}`,
        `- Seatbelt 可用: ${latestHealth.seatbeltAvailable ? 'YES' : 'NO'}`,
        `- Kill-Switch 就绪: ${latestHealth.killSwitchReady ? 'YES' : 'NO'}`,
        `- 出口漂移: ${latestHealth.driftDetected ? 'YES' : 'NO'}`
      ]
    : ['- (尚未执行健康体检)']

  const markdown = redactShieldText(
    [
      '# Tavro Shield 脱敏诊断报告',
      `生成时间: ${generatedAt}`,
      '',
      '## 策略摘要',
      `- 全局开关: ${settings.enabled ? '开启' : '关闭'}`,
      `- 隔离级别: ${settings.isolationTier}`,
      `- Kill-Switch: ${settings.killSwitchEnabled ? '开启' : '关闭'}`,
      `- 出口漂移阻断: ${settings.blockOnExitDrift ? '开启' : '关闭'}`,
      `- 环境指纹净化: ${settings.scrubEnvironment ? '开启' : '关闭'}`,
      `- 隐私目录硬锁: ${settings.blockPersonalPrivacyPaths ? '开启' : '关闭'}`,
      '',
      '## 代理节点目录',
      ...nodeLines,
      '',
      '## 账号绑定',
      ...bindingLines,
      '',
      '## 最近出口体检',
      ...healthSection,
      '',
      '## 阻断记录',
      ...blockedLines
    ].join('\n')
  )

  return {
    generatedAt,
    markdown,
    summary: {
      enabled: settings.enabled,
      isolationTier: settings.isolationTier,
      nodeCount: settings.nodes.length,
      bindingCount: settings.bindings.length,
      seatbeltAvailable,
      blockedCount: blockedEvents.length
    }
  }
}
