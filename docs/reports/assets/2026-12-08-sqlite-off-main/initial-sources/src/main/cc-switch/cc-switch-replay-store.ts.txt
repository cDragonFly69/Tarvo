import { createHash } from 'node:crypto'
import { chmod, lstat } from 'node:fs/promises'
import { join } from 'node:path'
import { getAppEnvironment } from '../../shared/app-lifecycle/app-environment'
import { assertJsonTextStructureWithinLimits } from '../../shared/json-stream/json-text-structure-limit'
import {
  assertRegularToolFile,
  privateToolDirectory,
  readToolFile
} from '../tavro-tools/tavro-tool-files'
import { durableWriteTempPath, writeFileDurable } from '../filesystem/durable-file-write'
import type { ResolvedCcSwitchProvider } from './cc-switch-provider'
import { readModelReasoningReplay } from './protocol/model-reasoning-replay'
import {
  MODEL_REPLAY_TOKEN_PREFIX,
  ModelProtocolError,
  protocolObject,
  type JsonObject,
  type ModelProtocol,
  type ModelReasoningReplay,
  type ModelReplayRecorder,
  type ModelReplayResolver
} from './protocol/model-protocol-types'

export const MAX_MODEL_REPLAY_BYTES = 8 * 1024 * 1024
const MAX_REQUEST_REPLAY_BYTES = 32 * 1024 * 1024
const MAX_REQUEST_REPLAY_TOKENS = 1024
const REPLAY_TOKEN = new RegExp(`^${MODEL_REPLAY_TOKEN_PREFIX}[a-f0-9]{32}$`)
type ReplayRoute = Pick<ResolvedCcSwitchProvider, 'app' | 'endpointIdentity'>
export type CcSwitchReplaySession = {
  resolve: ModelReplayResolver
  record: ModelReplayRecorder
  flush: () => Promise<void>
}

function validToken(token: string): void {
  if (!REPLAY_TOKEN.test(token)) {
    throw new ModelProtocolError('Invalid model reasoning replay reference.')
  }
}

function requestTokens(body: JsonObject, protocol: ModelProtocol): string[] {
  const tokens = new Set<string>()
  const remember = (value: unknown): void => {
    if (typeof value === 'string' && value.startsWith(MODEL_REPLAY_TOKEN_PREFIX)) {
      validToken(value)
      tokens.add(value)
      if (tokens.size > MAX_REQUEST_REPLAY_TOKENS) {
        throw new ModelProtocolError('Too many model reasoning replay references.', 413)
      }
    }
  }
  const input = protocol === 'responses' ? body.input : body.messages
  for (const raw of Array.isArray(input) ? input : []) {
    const row = protocolObject(raw)
    if (protocol === 'responses' && row.type === 'reasoning') {
      remember(row.id)
    } else if (protocol === 'anthropic' && Array.isArray(row.content)) {
      for (const rawPart of row.content) {
        const part = protocolObject(rawPart)
        if (part.type === 'thinking') {
          remember(part.signature)
        }
      }
    }
  }
  return [...tokens]
}

async function privateDirectory(path: string): Promise<string> {
  const directory = await privateToolDirectory(path)
  if (process.platform !== 'win32') {
    await chmod(directory, 0o700)
  }
  return directory
}

/** Replay references survive app restarts and are scoped without retaining provider credentials. */
export class CcSwitchReplayStore {
  constructor(
    private readonly resolveRoot: () => string = () =>
      join(getAppEnvironment().getPath('userData'), 'cc-switch-reasoning')
  ) {}

  async prepare(
    route: ReplayRoute,
    model: string,
    body: JsonObject,
    protocol: ModelProtocol
  ): Promise<CcSwitchReplaySession> {
    const scope = createHash('sha256')
      .update(JSON.stringify([route.app, route.endpointIdentity, model]))
      .digest('hex')
    const resolved = new Map<string, ModelReasoningReplay>()
    const pending = new Map<string, string>()
    let loadedBytes = 0
    let queuedBytes = 0
    const getDirectory = async (): Promise<string> =>
      privateDirectory(join(await privateDirectory(this.resolveRoot()), scope))
    for (const token of requestTokens(body, protocol)) {
      const loaded = await this.read(await getDirectory(), scope, token)
      loadedBytes += loaded.bytes
      this.assertRequestSize(loadedBytes)
      resolved.set(token, loaded.replay)
    }
    return {
      resolve: (token) => resolved.get(token),
      record: (token, replay) => {
        validToken(token)
        if (pending.has(token) || resolved.has(token)) {
          throw new ModelProtocolError('Duplicate model reasoning replay reference.', 502)
        }
        const text = JSON.stringify({
          version: 1,
          scope,
          token,
          replay: readModelReasoningReplay(replay)
        })
        const bytes = Buffer.byteLength(text)
        if (bytes > MAX_MODEL_REPLAY_BYTES || pending.size >= MAX_REQUEST_REPLAY_TOKENS) {
          throw new ModelProtocolError('Model reasoning state exceeds the storage limit.', 413)
        }
        queuedBytes += bytes
        this.assertRequestSize(queuedBytes)
        pending.set(token, text)
      },
      flush: async () => {
        if (!pending.size) {
          return
        }
        const root = await getDirectory()
        for (const [token, text] of pending) {
          const file = join(root, `${token}.json`)
          await assertRegularToolFile(file, true)
          await writeFileDurable(durableWriteTempPath(file), file, text, 0o600)
          pending.delete(token)
        }
      }
    }
  }

  private assertRequestSize(bytes: number): void {
    if (bytes > MAX_REQUEST_REPLAY_BYTES) {
      throw new ModelProtocolError('Model reasoning history exceeds the storage limit.', 413)
    }
  }

  private async read(directory: string, scope: string, token: string) {
    const name = `${token}.json`
    const file = join(directory, name)
    let bytes: Buffer
    try {
      await assertRegularToolFile(file)
      const stats = await lstat(file)
      if (stats.nlink !== 1 || (process.platform !== 'win32' && (stats.mode & 0o777) !== 0o600)) {
        throw new ModelProtocolError('Model reasoning state has unsafe file permissions.')
      }
      bytes = await readToolFile(directory, name, MAX_MODEL_REPLAY_BYTES)
    } catch (error) {
      if (error instanceof Error && 'code' in error && error.code === 'ENOENT') {
        throw new ModelProtocolError(
          'Model reasoning state is unavailable or belongs to another source or model. Start a new conversation.'
        )
      }
      throw error
    }
    const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes)
    assertJsonTextStructureWithinLimits(text, { structuralTokens: 100_000, nestingDepth: 64 })
    const row = protocolObject(JSON.parse(text))
    if (row.version !== 1 || row.scope !== scope || row.token !== token) {
      throw new ModelProtocolError('Model reasoning state does not match its replay reference.')
    }
    return { bytes: bytes.length, replay: readModelReasoningReplay(row.replay) }
  }
}
