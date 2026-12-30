import { randomUUID } from 'node:crypto'
import { closeSync, constants, fstatSync, openSync, readSync } from 'node:fs'
import { mkdir, rename, rm, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { errnoCodeOrUnknown } from '../../../shared/errors/errno-code'
import {
  DEFAULT_MANAGED_NETWORK_SETTINGS,
  managedNetworkStateSchema,
  type ManagedNetworkState
} from '../../../shared/network/managed-network'
import { validateNetworkSettings } from './network-policy'

const MAX_SETTINGS_BYTES = 65_536
// Its own file: older builds refuse to start on a settings key they do not know.
const CLAUDE_REQUIREMENT_FILE = 'claude-strict-proxy-requirement.json'

/** The file's text, or null when there is no file. */
function readSettingsText(path: string): string | null {
  let descriptor: number
  try {
    descriptor = openSync(path, constants.O_RDONLY | constants.O_NONBLOCK)
  } catch (error) {
    if (errnoCodeOrUnknown(error) === 'ENOENT') {
      return null
    }
    throw error
  }
  try {
    const info = fstatSync(descriptor)
    if (!info.isFile() || info.size > MAX_SETTINGS_BYTES) {
      throw new Error('The managed network settings file is invalid or too large.')
    }
    const buffer = Buffer.alloc(info.size + 1)
    const size = readSync(descriptor, buffer, 0, buffer.length, 0)
    if (size !== info.size) {
      throw new Error('The managed network settings file changed while being read.')
    }
    return buffer.toString('utf8', 0, size)
  } finally {
    closeSync(descriptor)
  }
}

export class NetworkSettingsStore {
  private state: ManagedNetworkState = {
    settings: structuredClone(DEFAULT_MANAGED_NETWORK_SETTINGS),
    revision: 0
  }
  private saving = false
  // Undecided until strict proxy is first on, which then makes it required.
  private claudeRequirement: boolean | undefined
  private savedClaudeRequirement: boolean | undefined
  private readonly claudeRequirementPath: string

  constructor(private readonly path: string) {
    this.claudeRequirementPath = join(dirname(path), CLAUDE_REQUIREMENT_FILE)
  }

  get claudeRequiresStrictProxy(): boolean {
    return this.claudeRequirement === true
  }

  loadBeforeReady(): void {
    this.claudeRequirement = this.savedClaudeRequirement = this.readClaudeRequirement()
    const text = readSettingsText(this.path)
    if (text !== null) {
      const raw = managedNetworkStateSchema.parse(JSON.parse(text))
      this.state = { settings: validateNetworkSettings(raw.settings), revision: raw.revision }
    }
    this.claudeRequirement ??= this.state.settings.strictProxy || undefined
  }

  private readClaudeRequirement(): boolean | undefined {
    try {
      const text = readSettingsText(this.claudeRequirementPath)
      // Only an explicit `false` lifts it, so a damaged file still protects.
      return text === null ? undefined : JSON.parse(text)?.required !== false
    } catch {
      return true
    }
  }

  async setClaudeRequiresStrictProxy(required: boolean): Promise<void> {
    // Protect at once; lift only after the choice is safely on disk.
    this.claudeRequirement = this.claudeRequirement === true || required
    await this.writeClaudeRequirement(required)
    this.claudeRequirement = required
  }

  /** Records a requirement that strict proxy switched on, so turning strict proxy off cannot lose it. */
  async saveClaudeRequirement(): Promise<void> {
    if (this.claudeRequirement !== undefined) {
      await this.writeClaudeRequirement(this.claudeRequirement)
    }
  }

  private async writeClaudeRequirement(required: boolean): Promise<void> {
    if (this.savedClaudeRequirement === required) {
      return
    }
    await this.replaceFile(this.claudeRequirementPath, { required })
    this.savedClaudeRequirement = required
  }

  private async replaceFile(path: string, value: unknown): Promise<void> {
    const temporary = `${path}.${randomUUID()}.tmp`
    try {
      await mkdir(dirname(path), { recursive: true })
      await writeFile(temporary, JSON.stringify(value), { mode: 0o600, flag: 'wx' })
      await rename(temporary, path)
    } catch (error) {
      await rm(temporary, { force: true })
      throw error
    }
  }

  snapshot(): ManagedNetworkState {
    return structuredClone(this.state)
  }

  async save(input: ManagedNetworkState): Promise<ManagedNetworkState> {
    if (this.saving) {
      throw new Error('Network settings are being saved. Try again.')
    }
    if (input.revision !== this.state.revision) {
      throw new Error('Network settings changed in another window. Reload them before saving.')
    }
    const next = { settings: input.settings, revision: input.revision + 1 }
    this.saving = true
    try {
      this.claudeRequirement ??= input.settings.strictProxy || undefined
      await this.saveClaudeRequirement()
      await this.replaceFile(this.path, next)
      this.state = next
      return this.snapshot()
    } finally {
      this.saving = false
    }
  }
}
