import { randomUUID } from 'node:crypto'
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import {
  DEFAULT_SHIELD_SETTINGS,
  SHIELD_REDACTED_PASSWORD_MASK,
  type ShieldAccountBinding,
  type ShieldAccountTarget,
  type ShieldHealthSnapshot,
  type ShieldNodeTestResult,
  type ShieldProxyNode,
  type ShieldRedactedReport,
  type ShieldSettings,
  type ShieldSnapshot
} from '../../../shared/security/shield-types'
import { invalidateSystemDnsCache } from '../../network/managed/claude-leak-health'
import { resolveShieldAccountProfileDir } from './shield-account-isolation'
import { runShieldHealthProbe, testShieldProxyNode } from './shield-health-probe'
import {
  buildRedactedShieldReport,
  redactShieldText,
  type ShieldBlockedEvent
} from './shield-redacted-report'
import { isSeatbeltAvailable } from './shield-seatbelt-profile'
import { redactShieldSettings } from './shield-node-url'
import {
  DEFAULT_ISOLATION_DEFAULT_VERSION,
  migrateLegacyIsolationDefault,
  shieldAccountBindingSchema,
  shieldProxyNodeSchema,
  shieldSettingsSchema
} from './shield-settings-migration'

export { buildShieldNodeUrl, redactShieldSettings } from './shield-node-url'
export { redactShieldText, type ShieldBlockedEvent }

function cloneSettings(settings: ShieldSettings): ShieldSettings {
  return {
    ...settings,
    nodes: settings.nodes.map((n) => ({ ...n })),
    bindings: settings.bindings.map((b) => ({ ...b }))
  }
}

export class ShieldSettingsStore {
  private settings: ShieldSettings | null = null
  private loadPromise: Promise<{ settings: ShieldSettings; migrated: boolean }> | null = null
  private writeQueue: Promise<void> = Promise.resolve()
  private readonly healthCache = new Map<string, ShieldHealthSnapshot>()
  private readonly healthInFlight = new Map<string, Promise<ShieldHealthSnapshot>>()
  private readonly blockedEvents: ShieldBlockedEvent[] = []
  private readonly userDataDir: string
  private readonly settingsPath: string

  constructor(userDataDir: string) {
    this.userDataDir = userDataDir
    this.settingsPath = join(userDataDir, 'shield-settings.json')
  }

  getUserDataDir(): string {
    return this.userDataDir
  }

  async load(): Promise<ShieldSettings> {
    if (this.settings) {
      return cloneSettings(this.settings)
    }
    if (!this.loadPromise) {
      this.loadPromise = this.readFromDisk().finally(() => {
        this.loadPromise = null
      })
    }
    const loaded = await this.loadPromise
    if (loaded.migrated) {
      loaded.migrated = false
      this.persist(loaded.settings).catch(() => {})
    }
    return cloneSettings(loaded.settings)
  }

  private async readFromDisk(): Promise<{ settings: ShieldSettings; migrated: boolean }> {
    try {
      const raw = await readFile(this.settingsPath, 'utf8')
      const parsed = shieldSettingsSchema.safeParse(JSON.parse(raw))
      if (parsed.success) {
        const d = parsed.data
        const migrated =
          (d.isolationDefaultVersion ?? 0) < DEFAULT_ISOLATION_DEFAULT_VERSION ||
          d.isolationTier === 'vm-isolation' ||
          d.autoStopVmOnClose !== undefined
        this.settings = migrateLegacyIsolationDefault(d)
        return { settings: this.settings, migrated }
      }
    } catch {
      /* Invalid or missing settings fall back to defaults. */
    }
    this.settings = cloneSettings({
      ...DEFAULT_SHIELD_SETTINGS,
      isolationDefaultVersion: DEFAULT_ISOLATION_DEFAULT_VERSION
    })
    return { settings: this.settings, migrated: false }
  }

  private async persist(next: ShieldSettings): Promise<void> {
    this.settings = cloneSettings(next)
    const serialized = `${JSON.stringify(this.settings, null, 2)}\n`
    this.writeQueue = this.writeQueue.then(async () => {
      await mkdir(dirname(this.settingsPath), { recursive: true, mode: 0o700 })
      const tempPath = `${this.settingsPath}.tmp.${process.pid}.${randomUUID()}`
      await writeFile(tempPath, serialized, { encoding: 'utf8', mode: 0o600 })
      await rename(tempPath, this.settingsPath)
    })
    await this.writeQueue
  }

  private healthKey(agent?: string, accountKey?: string): string {
    return `${agent ?? ''}:${accountKey ?? ''}`
  }

  getCachedTimezone(agent?: string, accountKey?: string): string | undefined {
    const now = Date.now()
    const freshTz = (snap?: ShieldHealthSnapshot) =>
      snap && now - snap.probedAt < snap.staleAfterMs ? snap.timezone : undefined
    const direct =
      freshTz(this.healthCache.get(this.healthKey(agent, accountKey))) ??
      freshTz(this.healthCache.get(this.healthKey()))
    if (direct) {
      return direct
    }
    const targetAgent = agent ?? ''
    let latest: ShieldHealthSnapshot | undefined
    for (const [key, snap] of this.healthCache.entries()) {
      const keyAgent = key.slice(0, Math.max(0, key.indexOf(':')))
      if (
        (keyAgent === targetAgent || keyAgent === '') &&
        freshTz(snap) &&
        (!latest || snap.probedAt > latest.probedAt)
      ) {
        latest = snap
      }
    }
    return latest?.timezone
  }

  clearCachedHealthAndBlockedState(): void {
    this.healthCache.clear()
    this.blockedEvents.length = 0
  }

  recordBlockedReason(reason: string): void {
    const redacted = redactShieldText(reason)
    this.blockedEvents.push({ at: Date.now(), reason: redacted })
    if (this.blockedEvents.length > 20) {
      this.blockedEvents.shift()
    }
    for (const [key, snap] of this.healthCache) {
      this.healthCache.set(key, { ...snap, lastBlockedReason: redacted })
    }
  }

  async getSnapshot(params?: { agent?: string; accountKey?: string }): Promise<ShieldSnapshot> {
    const settings = await this.load()
    const cached =
      this.healthCache.get(this.healthKey(params?.agent, params?.accountKey)) ??
      this.healthCache.get(this.healthKey()) ??
      null
    const profileRoot =
      params?.agent && params?.accountKey
        ? resolveShieldAccountProfileDir(this.userDataDir, params.agent, params.accountKey)
        : undefined
    return {
      settings: redactShieldSettings(settings),
      health: cached ? { ...cached } : null,
      ...(profileRoot && { profileRoot })
    }
  }

  async updateSettings(patch: Partial<ShieldSettings>): Promise<ShieldSnapshot> {
    const current = await this.load()
    const version = patch.isolationDefaultVersion ?? current.isolationDefaultVersion ?? 0
    const merged: ShieldSettings = {
      ...current,
      ...patch,
      isolationDefaultVersion: Math.max(version, DEFAULT_ISOLATION_DEFAULT_VERSION),
      nodes: patch.nodes ? patch.nodes.map((n) => ({ ...n })) : current.nodes,
      bindings: patch.bindings ? patch.bindings.map((b) => ({ ...b })) : current.bindings
    }
    const validated = migrateLegacyIsolationDefault(shieldSettingsSchema.parse(merged))
    await this.persist(validated)
    invalidateSystemDnsCache()
    return this.getSnapshot()
  }

  async upsertNode(nodeInput: ShieldProxyNode): Promise<ShieldSnapshot> {
    const current = await this.load()
    const parsed = shieldProxyNodeSchema.parse(nodeInput)
    const existing = current.nodes.find((n) => n.id === parsed.id)
    const nextNode: ShieldProxyNode = {
      ...parsed,
      password:
        parsed.password === SHIELD_REDACTED_PASSWORD_MASK ? existing?.password : parsed.password
    }
    const nodes = existing
      ? current.nodes.map((n) => (n.id === nextNode.id ? nextNode : n))
      : [...current.nodes, nextNode]
    await this.persist({ ...current, nodes })
    invalidateSystemDnsCache()
    return this.getSnapshot()
  }

  async deleteNode(nodeId: string): Promise<ShieldSnapshot> {
    const current = await this.load()
    const nodes = current.nodes.filter((n) => n.id !== nodeId)
    const bindings = current.bindings.filter((b) => b.nodeId !== nodeId)
    await this.persist({ ...current, nodes, bindings })
    invalidateSystemDnsCache()
    return this.getSnapshot()
  }

  async testNode(nodeId: string): Promise<ShieldNodeTestResult> {
    const settings = await this.load()
    return testShieldProxyNode(settings, nodeId)
  }

  async bindAccount(bindingInput: ShieldAccountBinding): Promise<ShieldSnapshot> {
    const current = await this.load()
    const binding = shieldAccountBindingSchema.parse(bindingInput)
    const match = (b: ShieldAccountBinding) =>
      b.agent === binding.agent && b.accountKey === binding.accountKey
    const bindings = current.bindings.some(match)
      ? current.bindings.map((b) => (match(b) ? binding : b))
      : [...current.bindings, binding]
    await this.persist({ ...current, bindings })
    return this.getSnapshot({ agent: binding.agent, accountKey: binding.accountKey })
  }

  async clearTrustedExit(target: ShieldAccountTarget): Promise<ShieldSnapshot> {
    const current = await this.load()
    const bindings = current.bindings.map((b) =>
      b.agent === target.agent && b.accountKey === target.accountKey
        ? { agent: b.agent, accountKey: b.accountKey, nodeId: b.nodeId }
        : b
    )
    await this.persist({ ...current, bindings })
    this.healthCache.delete(this.healthKey(target.agent, target.accountKey))
    return this.getSnapshot(target)
  }

  async recordTrustedExit(
    target: ShieldAccountTarget,
    exit: { ip: string; country: string; timezone?: string }
  ): Promise<void> {
    const current = await this.load()
    const now = Date.now()
    const bindings = current.bindings.map((b) =>
      b.agent === target.agent && b.accountKey === target.accountKey
        ? {
            ...b,
            trustedExitIp: exit.ip,
            trustedCountry: exit.country,
            ...(exit.timezone ? { trustedTimezone: exit.timezone } : {}),
            trustedAt: now
          }
        : b
    )
    await this.persist({ ...current, bindings })
  }

  async probeHealth(params?: {
    agent?: string
    accountKey?: string
    forceRefresh?: boolean
  }): Promise<ShieldHealthSnapshot> {
    const settings = await this.load()
    const key = this.healthKey(params?.agent, params?.accountKey)
    const existing = this.healthCache.get(key)
    const now = Date.now()
    if (!params?.forceRefresh && existing && now - existing.probedAt < existing.staleAfterMs) {
      return { ...existing }
    }

    const pending = this.healthInFlight.get(key)
    if (pending) {
      return { ...(await pending) }
    }
    const probe = runShieldHealthProbe(this.userDataDir, {
      settings,
      agent: params?.agent,
      accountKey: params?.accountKey,
      forceRefresh: params?.forceRefresh,
      lastBlockedReason: this.blockedEvents.at(-1)?.reason
    }).then((snapshot) => {
      this.healthCache.set(key, snapshot)
      return snapshot
    })
    this.healthInFlight.set(key, probe)
    const done = () => this.healthInFlight.delete(key)
    probe.then(done, done)
    return { ...(await probe) }
  }

  async exportRedactedReport(): Promise<ShieldRedactedReport> {
    const settings = redactShieldSettings(await this.load())
    const latestHealth =
      Array.from(this.healthCache.values()).sort((a, b) => b.probedAt - a.probedAt)[0] ?? null
    return buildRedactedShieldReport({
      settings,
      latestHealth,
      blockedEvents: this.blockedEvents,
      seatbeltAvailable: isSeatbeltAvailable()
    })
  }
}

let sharedStore: ShieldSettingsStore | null = null

export function configureShieldSettingsStore(userDataDir: string): ShieldSettingsStore {
  sharedStore = new ShieldSettingsStore(userDataDir)
  return sharedStore
}

export function getShieldSettingsStore(): ShieldSettingsStore | null {
  return sharedStore
}

export function resetShieldSettingsStoreForTests(): void {
  sharedStore = null
}
