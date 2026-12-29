import { createHash, randomUUID } from 'node:crypto'
import { constants } from 'node:fs'
import { mkdir, open, rename, rm, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { errnoCodeOrUnknown } from '../../../shared/errors/errno-code'
import type { ClaudeSameIpSwitchAlert } from '../../../shared/network/managed-network'
import type { ManagedNetworkRouting } from './managed-network-routing'
import { probeClaudeEgressWithDeps } from './claude-egress-policy'
import { sanitizeProxyUrl } from './claude-proxy-blocked-log'

const MAX_HISTORY_BYTES = 32_768
const MAX_ACCOUNT_RECORDS = 32
const SAME_IP_WINDOW_MS = 24 * 60 * 60 * 1000

function ipFingerprint(ip: string): string {
  return createHash('sha256').update(ip).digest('hex')
}

export type ClaudeAccountIpRecord = {
  accountId: string
  ipFingerprint: string
  observedAt: number
  proxyEndpoint: string | null
}

type PersistedAccountIpHistory = {
  lastActiveAccountId: string | null
  records: ClaudeAccountIpRecord[]
}

/**
 * Tracks recent active Claude accounts and their sanitized exit IPs (in-memory + 0600 disk file)
 * to detect when switching to a different Claude account lands on the exact same exit IP.
 */
export class ClaudeAccountIpHistory {
  private lastActiveAccountId: string | null = null
  private readonly records = new Map<string, ClaudeAccountIpRecord>()
  private writeChain: Promise<void> = Promise.resolve()
  private currentAlert: ClaudeSameIpSwitchAlert | null = null
  private readonly alertListeners = new Set<(alert: ClaudeSameIpSwitchAlert | null) => void>()

  constructor(private readonly filePath?: string) {}

  private loading?: Promise<void>
  load(): Promise<void> {
    return (this.loading ??= this.readHistory())
  }

  static forSettingsPath(settingsPath: string): ClaudeAccountIpHistory {
    const history = new ClaudeAccountIpHistory(
      join(dirname(settingsPath), 'claude-account-ip-history.json')
    )
    return history
  }

  getAlert(): ClaudeSameIpSwitchAlert | null {
    return this.currentAlert ? { ...this.currentAlert } : null
  }

  dismissAlert(): null {
    this.currentAlert = null
    this.emitAlert(null)
    return null
  }

  subscribeAlert(listener: (alert: ClaudeSameIpSwitchAlert | null) => void): () => void {
    this.alertListeners.add(listener)
    return () => this.alertListeners.delete(listener)
  }

  emitAlert(alert: ClaudeSameIpSwitchAlert | null): void {
    this.currentAlert = alert
    const payload = alert ? { ...alert } : null
    for (const listener of this.alertListeners) {
      try {
        listener(payload)
      } catch {
        // Keep listener errors isolated from network operations.
      }
    }
  }

  private async readHistory(): Promise<void> {
    if (!this.filePath) {
      return
    }
    let descriptor
    try {
      descriptor = await open(this.filePath, constants.O_RDONLY | constants.O_NONBLOCK)
    } catch (error) {
      if (errnoCodeOrUnknown(error) === 'ENOENT') {
        return
      }
      console.warn('无法打开 Claude 账号出口记录')
      return
    }
    try {
      const info = await descriptor.stat()
      if (!info.isFile() || info.size > MAX_HISTORY_BYTES) {
        return
      }
      const buffer = Buffer.alloc(info.size + 1)
      const { bytesRead: size } = await descriptor.read(buffer, 0, buffer.length, 0)
      if (size !== info.size) {
        return
      }
      const parsed: Partial<PersistedAccountIpHistory> = JSON.parse(
        buffer.toString('utf8', 0, size)
      )
      if (typeof parsed.lastActiveAccountId === 'string' && parsed.lastActiveAccountId.trim()) {
        this.lastActiveAccountId = parsed.lastActiveAccountId.trim()
      }
      if (Array.isArray(parsed.records)) {
        for (const item of parsed.records.slice(0, MAX_ACCOUNT_RECORDS)) {
          if (
            item &&
            typeof item.accountId === 'string' &&
            item.accountId.trim() &&
            typeof item.ipFingerprint === 'string' &&
            item.ipFingerprint.trim() &&
            typeof item.observedAt === 'number' &&
            Number.isFinite(item.observedAt)
          ) {
            this.records.set(item.accountId.trim(), {
              accountId: item.accountId.trim(),
              ipFingerprint: item.ipFingerprint.trim(),
              observedAt: item.observedAt,
              proxyEndpoint: sanitizeProxyUrl(item.proxyEndpoint)
            })
          }
        }
      }
    } catch {
      console.warn('无法读取 Claude 账号出口记录')
    } finally {
      await descriptor.close()
    }
  }

  flush(): Promise<void> {
    return this.writeChain
  }

  private persist(): void {
    if (!this.filePath) {
      return
    }
    const targetPath = this.filePath
    const payload: PersistedAccountIpHistory = {
      lastActiveAccountId: this.lastActiveAccountId,
      records: this.listRecords().map((entry) => ({ ...entry, proxyEndpoint: null }))
    }
    this.writeChain = this.writeChain.then(async () => {
      const tempPath = `${targetPath}.${randomUUID()}.tmp`
      try {
        await mkdir(dirname(targetPath), { recursive: true })
        await writeFile(tempPath, JSON.stringify(payload), { mode: 0o600, flag: 'wx' })
        await rename(tempPath, targetPath)
      } catch {
        console.warn('无法保存 Claude 账号出口记录')
        await rm(tempPath, { force: true }).catch(() => undefined)
      }
    })
  }

  listRecords(): ClaudeAccountIpRecord[] {
    return [...this.records.values()]
      .sort((a, b) => b.observedAt - a.observedAt)
      .slice(0, MAX_ACCOUNT_RECORDS)
  }

  getLastActiveAccountId(): string | null {
    return this.lastActiveAccountId
  }

  recordAccountExitIp(
    accountId: string,
    exitIp: string | null | undefined,
    proxyEndpoint?: string | null,
    now = Date.now()
  ): void {
    const id = accountId.trim()
    const ip = exitIp?.trim()
    if (!id || !ip) {
      return
    }
    this.lastActiveAccountId = id
    this.records.set(id, {
      accountId: id,
      ipFingerprint: ipFingerprint(ip),
      observedAt: now,
      proxyEndpoint: sanitizeProxyUrl(proxyEndpoint)
    })
    if (this.records.size > MAX_ACCOUNT_RECORDS) {
      const oldest = [...this.records.values()].sort((a, b) => a.observedAt - b.observedAt)[0]
      if (oldest) {
        this.records.delete(oldest.accountId)
      }
    }
    this.persist()
  }

  checkSameIpSwitch(
    newAccountId: string,
    currentExitIp: string | null | undefined,
    now = Date.now()
  ): ClaudeSameIpSwitchAlert | null {
    const nextId = newAccountId.trim()
    const ip = currentExitIp?.trim()
    if (!nextId || !ip) {
      return null
    }
    const previous = this.lastActiveAccountId
    const fingerprint = ipFingerprint(ip)
    let matchedOther: ClaudeAccountIpRecord | null = null
    for (const record of this.listRecords()) {
      if (record.accountId === nextId || record.accountId !== previous) {
        continue
      }
      if (now - record.observedAt > SAME_IP_WINDOW_MS) {
        continue
      }
      if (record.ipFingerprint === fingerprint) {
        matchedOther = record
        break
      }
    }
    this.recordAccountExitIp(nextId, ip, undefined, now)
    if (!matchedOther) {
      return null
    }
    return {
      id: `same-ip-${now}-${nextId}`,
      accountId: nextId,
      otherAccountId: matchedOther.accountId,
      exitIp: ip,
      detectedAt: now
    }
  }
}

export async function activateClaudeAccountOnNetwork(input: {
  accountId: string | null
  routing: ManagedNetworkRouting
  start: () => Promise<void>
  history: ClaudeAccountIpHistory
  probeEgress?: (proxyUrl: string) => Promise<{ ip: string | null } | null>
}): Promise<ClaudeSameIpSwitchAlert | null> {
  const { routing, history } = input
  const nextId = input.accountId?.trim() || null
  const activeId = routing.getActiveClaudeAccountId()
  routing.setActiveClaudeAccountId(nextId)
  await history.load()
  if (routing.getActiveClaudeAccountId() !== nextId) {
    return null
  }
  const previousId = activeId ?? history.getLastActiveAccountId()
  if (history.getAlert() && previousId !== nextId) {
    history.dismissAlert()
  }
  if (!nextId || !['auto', 'proxy'].includes(routing.effectiveSettings().claudeProxy.mode)) {
    return null
  }
  await input.start()
  const host = 'api.anthropic.com'
  await routing.prepareClaudeAutoRoute(host)
  if (routing.getActiveClaudeAccountId() !== nextId) {
    return null
  }
  const { proxy, upstreamProxy } = routing.claudeRouteFor(host)
  if (!proxy) {
    return null
  }
  const probe = await (input.probeEgress?.(proxy) ??
    probeClaudeEgressWithDeps(proxy, { upstreamProxy }))
  if (!probe?.ip || routing.getActiveClaudeAccountId() !== nextId) {
    return null
  }
  if (!previousId || previousId === nextId) {
    history.recordAccountExitIp(nextId, probe.ip, proxy)
    return null
  }
  const alert = history.checkSameIpSwitch(nextId, probe.ip)
  if (alert) {
    history.emitAlert(alert)
  }
  return alert
}
