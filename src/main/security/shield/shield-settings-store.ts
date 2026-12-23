import { randomUUID } from 'node:crypto'
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { z } from 'zod'
import {
  DEFAULT_SHIELD_SETTINGS,
  SHIELD_REDACTED_PASSWORD_MASK,
  SHIELD_VM_ISOLATION_NOTICE,
  type ShieldAccountBinding,
  type ShieldAccountTarget,
  type ShieldHealthSnapshot,
  type ShieldNodeTestResult,
  type ShieldProxyNode,
  type ShieldRedactedReport,
  type ShieldSettings,
  type ShieldSnapshot
} from '../../../shared/security/shield-types'
import { resolveShieldAccountProfileDir } from './shield-account-isolation'
import { runShieldHealthProbe, testShieldProxyNode } from './shield-health-probe'
import {
  buildRedactedShieldReport,
  redactShieldText,
  type ShieldBlockedEvent
} from './shield-redacted-report'
import { isSeatbeltAvailable } from './shield-seatbelt-profile'
import { redactShieldSettings } from './shield-node-url'

export { buildShieldNodeUrl, redactShieldSettings } from './shield-node-url'

export { redactShieldText, type ShieldBlockedEvent }

const shieldProxyNodeSchema = z.object({
  id: z.string().min(1).max(128),
  name: z.string().min(1).max(128),
  protocol: z.enum(['socks5', 'http', 'https']),
  host: z.string().min(1).max(255),
  port: z.number().int().min(1).max(65535),
  username: z.string().max(256).optional(),
  password: z.string().max(512).optional(),
  regionLabel: z.string().max(128).optional(),
  timezone: z.string().max(128).optional()
})

const shieldAccountBindingSchema = z.object({
  agent: z.string().min(1).max(64),
  accountKey: z.string().min(1).max(256),
  nodeId: z.string().min(1).max(128),
  trustedExitIp: z.string().max(64).optional(),
  trustedCountry: z.string().max(16).optional(),
  trustedTimezone: z.string().max(128).optional(),
  trustedAt: z.number().int().nonnegative().optional()
})

const shieldSettingsSchema = z.object({
  enabled: z.boolean(),
  isolationTier: z.enum(['off', 'seatbelt-standard', 'vm-isolation']),
  killSwitchEnabled: z.boolean(),
  blockOnExitDrift: z.boolean(),
  scrubEnvironment: z.boolean(),
  blockPersonalPrivacyPaths: z.boolean(),
  nodes: z.array(shieldProxyNodeSchema),
  bindings: z.array(shieldAccountBindingSchema)
})

function migrateLegacyIsolationDefault(settings: ShieldSettings): ShieldSettings {
  // Older builds enabled blocking isolation by default; observation mode starts quiet.
  if (settings.isolationTier === 'seatbelt-standard') {
    return { ...settings, isolationTier: 'off', killSwitchEnabled: false, blockOnExitDrift: false }
  }
  return settings
}

function cloneSettings(settings: ShieldSettings): ShieldSettings {
  return {
    ...settings,
    nodes: settings.nodes.map((n) => ({ ...n })),
    bindings: settings.bindings.map((b) => ({ ...b }))
  }
}

export class ShieldSettingsStore {
  private settings: ShieldSettings | null = null
  private loadPromise: Promise<ShieldSettings> | null = null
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
    return cloneSettings(await this.loadPromise)
  }

  private async readFromDisk(): Promise<ShieldSettings> {
    try {
      const raw = await readFile(this.settingsPath, 'utf8')
      const parsed = shieldSettingsSchema.safeParse(JSON.parse(raw))
      if (parsed.success) {
        this.settings = migrateLegacyIsolationDefault(parsed.data)
        return this.settings
      }
    } catch {
      // Missing or invalid file falls back to defaults without blocking startup.
    }
    this.settings = cloneSettings(DEFAULT_SHIELD_SETTINGS)
    return this.settings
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
    const key = this.healthKey(params?.agent, params?.accountKey)
    const cached = this.healthCache.get(key) ?? this.healthCache.get(this.healthKey()) ?? null
    const profileRoot =
      params?.agent && params?.accountKey
        ? resolveShieldAccountProfileDir(this.userDataDir, params.agent, params.accountKey)
        : undefined
    return {
      settings: redactShieldSettings(settings),
      health: cached ? { ...cached } : null,
      ...(settings.isolationTier === 'vm-isolation'
        ? { vmIsolationNotice: SHIELD_VM_ISOLATION_NOTICE }
        : {}),
      ...(profileRoot ? { profileRoot } : {})
    }
  }

  async updateSettings(patch: Partial<ShieldSettings>): Promise<ShieldSnapshot> {
    const current = await this.load()
    const merged: ShieldSettings = {
      ...current,
      ...patch,
      nodes: patch.nodes ? patch.nodes.map((n) => ({ ...n })) : current.nodes,
      bindings: patch.bindings ? patch.bindings.map((b) => ({ ...b })) : current.bindings
    }
    const validated = shieldSettingsSchema.parse(merged)
    await this.persist(validated)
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
    return this.getSnapshot()
  }

  async deleteNode(nodeId: string): Promise<ShieldSnapshot> {
    const current = await this.load()
    const nodes = current.nodes.filter((n) => n.id !== nodeId)
    const bindings = current.bindings.filter((b) => b.nodeId !== nodeId)
    await this.persist({ ...current, nodes, bindings })
    return this.getSnapshot()
  }

  async testNode(nodeId: string): Promise<ShieldNodeTestResult> {
    const settings = await this.load()
    return testShieldProxyNode(settings, nodeId)
  }

  async bindAccount(bindingInput: ShieldAccountBinding): Promise<ShieldSnapshot> {
    const current = await this.load()
    const binding = shieldAccountBindingSchema.parse(bindingInput)
    const exists = current.bindings.some(
      (b) => b.agent === binding.agent && b.accountKey === binding.accountKey
    )
    const bindings = exists
      ? current.bindings.map((b) =>
          b.agent === binding.agent && b.accountKey === binding.accountKey ? binding : b
        )
      : [...current.bindings, binding]
    await this.persist({ ...current, bindings })
    return this.getSnapshot({ agent: binding.agent, accountKey: binding.accountKey })
  }

  async clearTrustedExit(target: ShieldAccountTarget): Promise<ShieldSnapshot> {
    const current = await this.load()
    const bindings = current.bindings.map((b) => {
      if (b.agent !== target.agent || b.accountKey !== target.accountKey) {
        return b
      }
      return {
        agent: b.agent,
        accountKey: b.accountKey,
        nodeId: b.nodeId
      }
    })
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
    const bindings = current.bindings.map((b) => {
      if (b.agent !== target.agent || b.accountKey !== target.accountKey) {
        return b
      }
      return {
        ...b,
        trustedExitIp: exit.ip,
        trustedCountry: exit.country,
        ...(exit.timezone ? { trustedTimezone: exit.timezone } : {}),
        trustedAt: now
      }
    })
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

    // Coalesce concurrent probes for the same account: opening the popover or
    // refocusing the window must not start parallel docker exec rounds.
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
