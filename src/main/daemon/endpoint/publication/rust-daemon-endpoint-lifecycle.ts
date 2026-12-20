import { chmod, unlink, writeFile } from 'node:fs/promises'
import type { DaemonFileLog } from '../../observability/daemon-file-log'
import type { ParsedDaemonPid } from '../identity/daemon-pid-file-parse'
import { DaemonEndpointUnavailableError } from './daemon-endpoint-ownership'
import { unlinkOwnedDaemonPidFile, unlinkOwnedDaemonTokenFile } from '../../launch/daemon-spawner'
import {
  createRustDaemonLifecycleClient,
  type RustDaemonLifecycleClient,
  type RustEndpointOwnershipState,
  type RustEndpointPublishOutcome,
  type RustSocketIdentity,
  type RustSocketProbeOutcome
} from '../../../rust-runtime/rust-daemon-lifecycle-client'

export async function bindPathViaRust(
  client: RustDaemonLifecycleClient,
  socketPath: string
): Promise<string> {
  if (process.platform === 'win32') {
    return socketPath
  }
  return client.endpointBindPath(socketPath)
}

export async function publishDaemonEndpointViaRust(
  client: RustDaemonLifecycleClient,
  boundPath: string,
  canonicalPath: string,
  timeoutMs?: number
): Promise<RustEndpointPublishOutcome> {
  if (process.platform === 'win32') {
    return { status: 'published', identity: null }
  }
  return client.endpointPublish(boundPath, canonicalPath, timeoutMs)
}

export async function readDaemonEndpointOwnershipStateViaRust(
  client: RustDaemonLifecycleClient,
  socketPath: string,
  owned: RustSocketIdentity | null
): Promise<RustEndpointOwnershipState> {
  if (process.platform === 'win32' || !owned) {
    return 'indeterminate'
  }
  return client.endpointOwnershipState(socketPath, owned)
}

export async function probeSocketConnectViaRust(
  client: RustDaemonLifecycleClient,
  socketPath: string,
  timeoutMs?: number
): Promise<RustSocketProbeOutcome> {
  return client.endpointProbe(socketPath, timeoutMs)
}

export async function parseDaemonPidFileViaRust(
  client: RustDaemonLifecycleClient,
  contents: string
): Promise<ParsedDaemonPid | null> {
  return client.parsePidFile(contents)
}

export async function salvagePidViaRust(
  client: RustDaemonLifecycleClient,
  contents: string
): Promise<number | null> {
  return client.salvagePid(contents)
}

export type RustDaemonEndpointLifecycleOptions = {
  socketPath: string
  tokenPath: string
  pidPath: string | null
  launchNonce: string | null
  token: string
  publishEndpointOwnership: () => void
  log: DaemonFileLog
  isServing: () => boolean
  onOwnershipLost: () => void
  client?: RustDaemonLifecycleClient
  executable?: string
}

/**
 * Rust-backed endpoint ownership lifecycle: `.p<hex>` bind, atomic link/rename takeover,
 * and inode ownership polling via `tavro-rust runtime-daemon-lifecycle`.
 */
export class RustDaemonEndpointLifecycle {
  private static readonly OWNERSHIP_POLL_MS = 30 * 1000
  private static readonly LOSS_CONFIRMATIONS = 2
  private readonly client: RustDaemonLifecycleClient
  private readonly ownsClient: boolean
  private ownedSocketIdentity: RustSocketIdentity | null = null
  private ownershipTimer: ReturnType<typeof setTimeout> | null = null
  private ownershipLossStreak = 0
  private ownershipLost = false

  constructor(private readonly options: RustDaemonEndpointLifecycleOptions) {
    this.ownsClient = !options.client
    this.client =
      options.client ??
      createRustDaemonLifecycleClient(
        options.executable ? { executable: options.executable } : undefined
      )
  }

  async bindPath(): Promise<string> {
    return bindPathViaRust(this.client, this.options.socketPath)
  }

  async secureBindPath(bindPath: string): Promise<void> {
    try {
      await chmod(bindPath, 0o600)
    } catch {
      // Best-effort on platforms that support it.
    }
  }

  async abandonBindPath(bindPath: string): Promise<void> {
    if (process.platform === 'win32') {
      return
    }
    try {
      await unlink(bindPath)
    } catch {
      // Already consumed by publication, or never created.
    }
  }

  async publish(bindPath: string): Promise<void> {
    const outcome = await publishDaemonEndpointViaRust(
      this.client,
      bindPath,
      this.options.socketPath
    )
    if (outcome.status !== 'published') {
      this.options.log.log('endpoint-publish-declined', { reason: outcome.status })
      throw new DaemonEndpointUnavailableError(outcome.status)
    }
    this.ownedSocketIdentity = outcome.identity
    let publishedOwnership = false
    try {
      this.options.publishEndpointOwnership()
      publishedOwnership = true
      await writeFile(this.options.tokenPath, this.options.token, { mode: 0o600 })
    } catch (error) {
      if (publishedOwnership && this.options.pidPath && this.options.launchNonce) {
        unlinkOwnedDaemonPidFile(this.options.pidPath, process.pid, this.options.launchNonce)
      }
      this.ownedSocketIdentity = null
      throw error
    }
  }

  async hasLostOwnership(): Promise<boolean> {
    if (this.ownershipLost) {
      return true
    }
    return (await this.observeOwnership()) === 'lost'
  }

  get lost(): boolean {
    return this.ownershipLost
  }

  startOwnershipWatch(): void {
    if (process.platform === 'win32' || !this.ownedSocketIdentity) {
      return
    }
    if (!this.ownershipTimer) {
      this.scheduleOwnershipWatch(RustDaemonEndpointLifecycle.OWNERSHIP_POLL_MS)
    }
  }

  private scheduleOwnershipWatch(delay: number): void {
    const timer = setTimeout(async () => {
      let next = RustDaemonEndpointLifecycle.OWNERSHIP_POLL_MS
      try {
        await this.checkOwnership()
      } catch (error) {
        this.options.log.log('endpoint-ownership-check-failed', { error: String(error) })
        next = Math.min(delay * 2, 120000)
      }
      if (this.ownershipTimer === timer) {
        this.scheduleOwnershipWatch(next)
      }
    }, delay)
    timer.unref()
    this.ownershipTimer = timer
  }

  stopOwnershipWatch(): void {
    if (this.ownershipTimer === null) {
      return
    }
    clearTimeout(this.ownershipTimer)
    this.ownershipTimer = null
  }

  retireUnstarted(): void {
    this.stopOwnershipWatch()
    unlinkOwnedDaemonTokenFile(this.options.tokenPath, this.options.token)
    if (this.options.pidPath && this.options.launchNonce) {
      unlinkOwnedDaemonPidFile(this.options.pidPath, process.pid, this.options.launchNonce)
    }
    this.ownedSocketIdentity = null
  }

  dispose(): void {
    this.stopOwnershipWatch()
    if (this.ownsClient) {
      this.client.dispose()
    }
  }

  async checkOwnership(): Promise<void> {
    if (process.platform === 'win32' || !this.ownedSocketIdentity) {
      return
    }
    if ((await this.observeOwnership()) !== 'lost') {
      return
    }
    this.ownershipLossStreak++
    if (this.ownershipLossStreak >= RustDaemonEndpointLifecycle.LOSS_CONFIRMATIONS) {
      this.requestRetirementForLoss()
    }
  }

  requestRetirementForLoss(): void {
    const alreadyLost = this.ownershipLost
    this.ownershipLost = true
    this.ownedSocketIdentity = null
    if (!alreadyLost) {
      this.options.log.log('endpoint-ownership-lost', {
        socketPath: this.options.socketPath
      })
    }
    this.stopOwnershipWatch()
    this.options.onOwnershipLost()
  }

  private async observeOwnership(): Promise<RustEndpointOwnershipState> {
    if (process.platform === 'win32' || !this.ownedSocketIdentity || !this.options.isServing()) {
      return 'indeterminate'
    }
    const state = await readDaemonEndpointOwnershipStateViaRust(
      this.client,
      this.options.socketPath,
      this.ownedSocketIdentity
    )
    if (state !== 'lost') {
      this.ownershipLossStreak = 0
    }
    return state
  }
}
