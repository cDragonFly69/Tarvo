import type { ManagedNetworkSettings } from '../../../shared/network/managed-network'
import type {
  NetworkDeepAuditAppliedStep,
  NetworkDeepAuditManualStep,
  NetworkDeepAuditOptimizeActionId,
  NetworkDeepAuditOptimizeResult,
  NetworkDeepAuditReport
} from '../../../shared/security/network-deep-audit-types'
import type {
  PinProxyNodeRequest,
  ProxyControllerState
} from '../../../shared/security/network-monitor-types'
import {
  buildHardenedManagedSettings,
  normalizeStrictLocalProxyOrigin,
  resolveVerifiedLocalProxyOrigin
} from './network-deep-audit-settings-hardener'
import type { FastestSafeNodeResult } from './proxy-controller-node-benchmark'

export { normalizeStrictLocalProxyOrigin }

export type ManagedNetworkSnapshotLike = {
  settings: ManagedNetworkSettings
  revision: number
  protectionActive: boolean
}

export type NetworkDeepAuditOptimizerDeps = {
  runAudit: () => Promise<NetworkDeepAuditReport>
  getManagedNetworkState?: () => ManagedNetworkSnapshotLike | null
  saveManagedNetworkSettings?: (state: {
    settings: ManagedNetworkSettings
    revision: number
  }) => Promise<ManagedNetworkSnapshotLike>
  probeLocalProxyUrl?: () => Promise<string | null>
  isProxyReachable?: (proxyUrl: string) => Promise<boolean>
  getProxyControllerState?: () => Promise<ProxyControllerState>
  pinProxyNode?: (
    request?: PinProxyNodeRequest
  ) => Promise<{ state: ProxyControllerState; changed: boolean }>
  findFastestSafeNode?: (options?: {
    excludeCurrent?: boolean
    maxCandidates?: number
  }) => Promise<FastestSafeNodeResult | null>
  disconnectClaudeConnections?: (reason: string) => void
  trustClaudeEgress?: () => Promise<void>
  refreshMonitorEgress?: () => Promise<void>
}

export async function optimizeNetworkFromDeepAudit(
  deps: NetworkDeepAuditOptimizerDeps
): Promise<NetworkDeepAuditOptimizeResult> {
  const initialReport = await deps.runAudit()
  const applied: NetworkDeepAuditAppliedStep[] = []
  const skipped: { action: NetworkDeepAuditOptimizeActionId; reason: string }[] = []
  const manualItems: NetworkDeepAuditManualStep[] = []
  let requiresRestartForQuic = false
  let switchedNode: { from?: string; to: string; latencyMs?: number } | undefined
  let shouldRefreshEgress = false

  const currentManaged = deps.getManagedNetworkState?.() ?? null
  if (currentManaged && deps.saveManagedNetworkSettings) {
    const prev = currentManaged.settings
    const probed = await deps.probeLocalProxyUrl?.().catch(() => null)
    const verifiedOrigin = await resolveVerifiedLocalProxyOrigin(
      [initialReport.proxyUrl, probed, prev.proxyUrl, prev.claudeProxy.url],
      deps.isProxyReachable
    )
    const prevClaudeNorm = normalizeStrictLocalProxyOrigin(prev.claudeProxy.url)
    const keepPrevClaudeUrl = Boolean(
      prevClaudeNorm &&
      (!deps.isProxyReachable || (await deps.isProxyReachable(prevClaudeNorm).catch(() => false)))
    )
    const { next, actions, skippedStrict } = buildHardenedManagedSettings(
      prev,
      verifiedOrigin,
      keepPrevClaudeUrl
    )
    if (skippedStrict) {
      skipped.push({
        action: 'enable-strict-proxy',
        reason: '未检测到当前可连通的本地 HTTP/HTTPS 代理，已跳过严格代理锁定以避免断网'
      })
    }
    if (actions.length > 0) {
      try {
        const saved = await deps.saveManagedNetworkSettings({
          revision: currentManaged.revision,
          settings: next
        })
        requiresRestartForQuic = Boolean(saved.settings.strictProxy && !saved.protectionActive)
        shouldRefreshEgress = true
        const seen = new Set<NetworkDeepAuditOptimizeActionId>()
        for (const step of actions) {
          if (!seen.has(step.action)) {
            seen.add(step.action)
            applied.push({ action: step.action, ok: true, detail: step.detail })
          }
        }
      } catch (error) {
        applied.push({
          action: 'enable-strict-proxy',
          ok: false,
          detail: error instanceof Error ? error.message : '保存托管网络设置失败'
        })
      }
    }
  }

  const controller = await deps.getProxyControllerState?.().catch(() => null)
  if (controller?.available && deps.pinProxyNode) {
    const anyAiRestricted = initialReport.aiPlatforms.some((p) => p.restrictedRegion)
    const anyAiMismatch = initialReport.aiPlatforms.some(
      (p) => p.reachable && !p.consistentWithPrimary
    )
    const forceAlt =
      initialReport.tcpStack.isWindowsRelay ||
      initialReport.tcpStack.lowMss ||
      initialReport.proxyHeaders.leaked ||
      anyAiRestricted
    let nodeHandled = false
    if ((forceAlt || initialReport.latencyGap.highRelayOverhead) && deps.findFastestSafeNode) {
      const cand = await deps.findFastestSafeNode({ excludeCurrent: forceAlt }).catch(() => null)
      const better = Boolean(
        cand &&
        cand.bestNode !== controller.currentNode &&
        (forceAlt ||
          cand.currentLatencyMs === null ||
          cand.bestLatencyMs <= Math.round(cand.currentLatencyMs * 0.78) ||
          cand.currentLatencyMs - cand.bestLatencyMs >= 60)
      )
      if (cand && better) {
        try {
          const pinRes = await deps.pinProxyNode({ node: cand.bestNode, groupName: cand.groupName })
          switchedNode = {
            from: controller.currentNode,
            to: cand.bestNode,
            latencyMs: cand.bestLatencyMs
          }
          if (pinRes.changed) {
            deps.disconnectClaudeConnections?.('DEEP_AUDIT_OPTIMIZED_NODE')
            shouldRefreshEgress = true
          }
          applied.push({
            action: 'select-fastest-node',
            ok: true,
            detail: `已优选并固定节点 ${cand.bestNode}（测速 ${cand.bestLatencyMs} ms）`
          })
          nodeHandled = true
        } catch (error) {
          applied.push({
            action: 'select-fastest-node',
            ok: false,
            detail: error instanceof Error ? error.message : '切换优选节点失败'
          })
        }
      } else {
        skipped.push({
          action: 'select-fastest-node',
          reason: '当前节点已是可用候选中的低延迟稳定节点，未切换'
        })
      }
    }
    if (
      !nodeHandled &&
      !controller.isPinned &&
      (controller.isAutoSwitch || !initialReport.endpointsConsistent || anyAiMismatch)
    ) {
      try {
        const pinRes = await deps.pinProxyNode({ groupName: controller.groupName })
        if (pinRes.changed) {
          deps.disconnectClaudeConnections?.('DEEP_AUDIT_PINNED_NODE')
          shouldRefreshEgress = true
        }
        const pinned = pinRes.state.currentNode ?? controller.currentNode ?? ''
        applied.push({
          action: 'pin-current-node',
          ok: true,
          detail: `已固定当前节点 ${pinned}`.trim()
        })
      } catch (error) {
        applied.push({
          action: 'pin-current-node',
          ok: false,
          detail: error instanceof Error ? error.message : '固定当前节点失败'
        })
      }
    }
  }

  if (shouldRefreshEgress) {
    await deps.refreshMonitorEgress?.().catch(() => {})
    if (!initialReport.aiPlatforms.some((p) => p.restrictedRegion)) {
      await deps.trustClaudeEgress?.().catch(() => {})
    }
  }

  const finalReport = shouldRefreshEgress || switchedNode ? await deps.runAudit() : initialReport
  for (const item of finalReport.items) {
    if (item.recommendedActions.includes('l3-vpn-guidance')) {
      manualItems.push({ action: 'l3-vpn-guidance' })
    }
    if (item.recommendedActions.includes('disable-ipv6-manual')) {
      manualItems.push({
        action: 'disable-ipv6-manual',
        ...(item.manualCommand ? { command: item.manualCommand } : {})
      })
    }
  }

  return {
    applied,
    skipped,
    manualItems,
    requiresRestartForQuic,
    ...(switchedNode ? { switchedNode } : {}),
    report: finalReport
  }
}
