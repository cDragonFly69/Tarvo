// Orchestrates in-app CLI downloads through the configured proxy and publishes live snapshots.

import { randomUUID } from 'node:crypto'
import type { GlobalSettings } from '../../shared/settings/global-settings-types'
import {
  isProxyCliInstallAgent,
  PROXY_CLI_INSTALL_AGENTS,
  redactProxyCliInstallText,
  resolveCliInstallProxyRedactionUrl,
  type ProxyCliInstallAgent,
  type ProxyCliInstallEntry,
  type ProxyCliInstallOperation,
  type ProxyCliInstallPhase,
  type ProxyCliInstallSnapshot
} from '../../shared/network/proxy-cli-install'
import type { AgentCliUpdateSettings } from '../agent-cli-update/agent-cli-own-install'
import { invalidateCachedAgentCliVersion } from '../agent-cli-update/agent-cli-version-cache'
import { detectProxyCliInstallEntry, type EntryDetection } from './proxy-cli-install-detection'
import {
  classifyProxyCliInstallError,
  executeProxyCliInstall,
  type ProxyCliInstallExecutorDeps
} from './proxy-cli-install-executor'
import { resolveProxyCliInstallRecipe } from './proxy-cli-install-recipes'

const PROGRESS_PUBLISH_INTERVAL_MS = 150

type ActiveOperation = {
  controller: AbortController
  promise: Promise<void>
}

export type ProxyCliInstallServiceDeps = ProxyCliInstallExecutorDeps & {
  getSettings: () => AgentCliUpdateSettings & GlobalSettings
  invalidateVersion?: (program: string) => void
  platform?: NodeJS.Platform
  arch?: string
  now?: () => number
}

export class ProxyCliInstallService {
  private revision = 0
  private snapshot: ProxyCliInstallSnapshot | null = null
  private readonly detections = new Map<ProxyCliInstallAgent, EntryDetection>()
  private readonly operations = new Map<ProxyCliInstallAgent, ProxyCliInstallOperation>()
  private readonly active = new Map<ProxyCliInstallAgent, ActiveOperation>()
  private readonly listeners = new Set<(snapshot: ProxyCliInstallSnapshot) => void>()
  private loading: Promise<void> | null = null
  private publishTimer: ReturnType<typeof setTimeout> | null = null
  private readonly platform: NodeJS.Platform
  private readonly arch: string
  private readonly now: () => number

  constructor(private readonly deps: ProxyCliInstallServiceDeps) {
    this.platform = deps.platform ?? process.platform
    this.arch = deps.arch ?? process.arch
    this.now = deps.now ?? Date.now
  }

  subscribe(listener: (snapshot: ProxyCliInstallSnapshot) => void): () => void {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  dispose(): void {
    if (this.publishTimer) {
      clearTimeout(this.publishTimer)
      this.publishTimer = null
    }
    for (const active of this.active.values()) {
      active.controller.abort()
    }
    this.listeners.clear()
  }

  async getSnapshot(): Promise<ProxyCliInstallSnapshot> {
    if (this.snapshot) {
      return this.snapshot
    }
    return await this.refresh()
  }

  async refresh(): Promise<ProxyCliInstallSnapshot> {
    if (!this.loading) {
      this.loading = this.detectAll().finally(() => {
        this.loading = null
      })
    }
    await this.loading
    this.publishNow()
    return this.snapshot!
  }

  async install(agent: ProxyCliInstallAgent): Promise<ProxyCliInstallSnapshot> {
    if (!isProxyCliInstallAgent(agent)) {
      throw new TypeError(`Unsupported agent CLI: ${String(agent)}`)
    }
    if (!this.snapshot) {
      await this.refresh()
    }
    if (this.active.has(agent)) {
      return this.snapshot!
    }
    const controller = new AbortController()
    const operation: ProxyCliInstallOperation = {
      id: randomUUID(),
      phase: 'preparing',
      downloadedBytes: 0,
      totalBytes: null,
      percent: null,
      startedAt: this.now(),
      viaProxy: false,
      proxyLabel: null
    }
    this.operations.set(agent, operation)
    let resolveDone: () => void = () => {}
    const promise = new Promise<void>((resolve) => {
      resolveDone = resolve
    })
    this.active.set(agent, { controller, promise })
    this.publishNow()
    void this.runInstall(agent, operation, controller.signal).finally(() => {
      this.active.delete(agent)
      resolveDone()
    })
    return this.snapshot!
  }

  async cancel(agent: ProxyCliInstallAgent): Promise<ProxyCliInstallSnapshot> {
    if (!isProxyCliInstallAgent(agent)) {
      throw new TypeError(`Unsupported agent CLI: ${String(agent)}`)
    }
    const active = this.active.get(agent)
    if (active) {
      active.controller.abort()
      await active.promise
    }
    return this.snapshot ?? (await this.getSnapshot())
  }

  /** Waits for the agent's running install (if any) to settle; useful for callers and tests. */
  async waitForInstall(agent: ProxyCliInstallAgent): Promise<ProxyCliInstallSnapshot> {
    const active = this.active.get(agent)
    if (active) {
      await active.promise
    }
    return this.snapshot ?? (await this.getSnapshot())
  }

  private detect(
    agent: ProxyCliInstallAgent,
    settings: AgentCliUpdateSettings & GlobalSettings,
    recheck: boolean
  ): Promise<EntryDetection> {
    return detectProxyCliInstallEntry(agent, settings, recheck, this.deps)
  }

  private async detectAll(): Promise<void> {
    const settings = this.deps.getSettings()
    const results = await Promise.all(
      PROXY_CLI_INSTALL_AGENTS.map(async (agent) => ({
        agent,
        detection: await this.detect(agent, settings, false)
      }))
    )
    for (const { agent, detection } of results) {
      if (!this.active.has(agent) || detection.installed) {
        this.detections.set(agent, detection)
      }
    }
  }

  private async runInstall(
    agent: ProxyCliInstallAgent,
    operation: ProxyCliInstallOperation,
    signal: AbortSignal
  ): Promise<void> {
    const settings = this.deps.getSettings()
    const proxyRedactionUrl = resolveCliInstallProxyRedactionUrl(settings)
    try {
      const result = await executeProxyCliInstall({
        agent,
        operation,
        signal,
        settings,
        platform: this.platform,
        arch: this.arch,
        deps: this.deps,
        previousProgram: this.detections.get(agent)?.program ?? null,
        invalidateVersion: this.deps.invalidateVersion ?? invalidateCachedAgentCliVersion,
        verify: (target, current, recheck) => this.detect(target, current, recheck),
        onPhase: (phase) => this.setPhase(operation, phase),
        onProgress: (downloadedBytes, totalBytes) =>
          this.updateProgress(operation, downloadedBytes, totalBytes)
      })
      this.detections.set(agent, result.detection)
      operation.phase = 'succeeded'
      operation.installedVersion = result.detection.installedVersion ?? result.installerVersion
      operation.finishedAt = this.now()
      this.publishNow()
    } catch (error) {
      if (signal.aborted) {
        operation.phase = 'cancelled'
        operation.errorCode = 'cancelled'
        operation.error = redactProxyCliInstallText('Installation cancelled.', proxyRedactionUrl)
        operation.finishedAt = this.now()
        this.publishNow()
        return
      }
      const mapped = classifyProxyCliInstallError(error, operation.phase)
      operation.phase = 'failed'
      operation.errorCode = mapped.code
      operation.error = redactProxyCliInstallText(mapped.message, proxyRedactionUrl)
      operation.finishedAt = this.now()
      console.warn(
        `[proxy-cli-install] ${agent} failed (${mapped.code}):`,
        redactProxyCliInstallText(mapped.message, proxyRedactionUrl)
      )
      this.publishNow()
    }
  }

  private setPhase(operation: ProxyCliInstallOperation, phase: ProxyCliInstallPhase): void {
    if (operation.phase !== phase) {
      operation.phase = phase
    }
    this.publishNow()
  }

  private updateProgress(
    operation: ProxyCliInstallOperation,
    downloadedBytes: number,
    totalBytes: number | null
  ): void {
    operation.downloadedBytes = Math.max(0, Math.round(downloadedBytes))
    operation.totalBytes =
      typeof totalBytes === 'number' && Number.isFinite(totalBytes) && totalBytes > 0
        ? Math.round(totalBytes)
        : null
    operation.percent =
      operation.totalBytes && operation.totalBytes > 0
        ? Math.min(99, Math.round((operation.downloadedBytes / operation.totalBytes) * 100))
        : null
    this.schedulePublish()
  }

  private schedulePublish(): void {
    if (this.publishTimer) {
      return
    }
    this.publishTimer = setTimeout(() => {
      this.publishTimer = null
      this.publishNow()
    }, PROGRESS_PUBLISH_INTERVAL_MS)
  }

  private publishNow(): void {
    if (this.publishTimer) {
      clearTimeout(this.publishTimer)
      this.publishTimer = null
    }
    this.flushPublish()
  }

  private flushPublish(): void {
    this.revision += 1
    const snapshot = this.buildSnapshot(this.revision)
    this.snapshot = snapshot
    for (const listener of this.listeners) {
      try {
        listener(snapshot)
      } catch {
        // Listener errors must never interrupt an installation.
      }
    }
  }

  private buildSnapshot(revision: number): ProxyCliInstallSnapshot {
    const entries: ProxyCliInstallEntry[] = PROXY_CLI_INSTALL_AGENTS.map((agent) => {
      const recipe = resolveProxyCliInstallRecipe(agent, this.platform, this.arch)
      const detection = this.detections.get(agent) ?? {
        installed: false,
        installedVersion: null,
        program: null
      }
      const operation = this.operations.get(agent) ?? null
      return {
        agent,
        supported: recipe.ok,
        unavailableReason: recipe.ok ? null : recipe.reason,
        installed: detection.installed,
        installedVersion: detection.installedVersion,
        program: detection.program,
        operation: operation ? { ...operation } : null
      }
    })
    return { revision, entries }
  }
}
