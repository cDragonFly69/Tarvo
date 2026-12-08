import { randomUUID } from 'node:crypto'
import { closeSync, constants, fstatSync, openSync, readSync } from 'node:fs'
import { mkdir, rename, rm, writeFile } from 'node:fs/promises'
import { dirname } from 'node:path'
import { errnoCodeOrUnknown } from '../../../shared/errors/errno-code'
import {
  DEFAULT_MANAGED_NETWORK_SETTINGS,
  managedNetworkStateSchema,
  type ManagedNetworkState
} from '../../../shared/network/managed-network'
import { validateNetworkSettings } from './network-policy'

const MAX_SETTINGS_BYTES = 65_536

export class NetworkSettingsStore {
  private state: ManagedNetworkState = {
    settings: structuredClone(DEFAULT_MANAGED_NETWORK_SETTINGS),
    revision: 0
  }
  private saving = false

  constructor(private readonly path: string) {}

  loadBeforeReady(): void {
    let descriptor: number
    try {
      descriptor = openSync(this.path, constants.O_RDONLY | constants.O_NONBLOCK)
    } catch (error) {
      if (errnoCodeOrUnknown(error) === 'ENOENT') {
        return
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
      const raw = managedNetworkStateSchema.parse(JSON.parse(buffer.toString('utf8', 0, size)))
      this.state = { settings: validateNetworkSettings(raw.settings), revision: raw.revision }
    } finally {
      closeSync(descriptor)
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
    const temporary = `${this.path}.${randomUUID()}.tmp`
    this.saving = true
    try {
      await mkdir(dirname(this.path), { recursive: true })
      await writeFile(temporary, JSON.stringify(next), { mode: 0o600, flag: 'wx' })
      await rename(temporary, this.path)
      this.state = next
      return this.snapshot()
    } catch (error) {
      await rm(temporary, { force: true })
      throw error
    } finally {
      this.saving = false
    }
  }
}
