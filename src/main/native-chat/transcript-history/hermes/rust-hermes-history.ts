import type { PipedProcessSpawner } from '@tavro/process-host/process-spec'
import type { NativeChatMessage } from '../../../../shared/native-chat/native-chat-types'
import { createRustUsageProcess } from '../../../usage/rollups/rust-usage-process'

type HermesRustResponse =
  | { kind: 'hermesHistory'; messages: NativeChatMessage[] | null }
  | { kind: 'hermesExists'; exists: boolean }
  | { kind: 'hermesError'; message: string }

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object'
}

function decodeHermesResponse(raw: string): HermesRustResponse {
  const parsed: unknown = JSON.parse(raw)
  if (!isRecord(parsed) || typeof parsed.kind !== 'string') {
    throw new Error('Invalid Rust Hermes history response.')
  }
  if (parsed.kind === 'hermesError' && typeof parsed.message === 'string') {
    return { kind: 'hermesError', message: parsed.message }
  }
  if (
    parsed.kind === 'hermesHistory' &&
    (parsed.messages === null || Array.isArray(parsed.messages))
  ) {
    return {
      kind: 'hermesHistory',
      // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: Rust tavro-history produces NativeChatMessage shape.
      messages: parsed.messages as NativeChatMessage[] | null
    }
  }
  if (parsed.kind === 'hermesExists' && typeof parsed.exists === 'boolean') {
    return { kind: 'hermesExists', exists: parsed.exists }
  }
  throw new Error('Invalid Rust Hermes history response.')
}

async function runHermesRequest(
  payload:
    | { kind: 'hermesHistory'; dbPath: string; sessionId: string }
    | { kind: 'hermesExists'; dbPath: string; sessionId: string },
  signal?: AbortSignal,
  spawnProcess?: PipedProcessSpawner
): Promise<HermesRustResponse> {
  signal?.throwIfAborted()
  const runtime = createRustUsageProcess({
    args: () => ['hermes-history'],
    label: 'tavro-rust Hermes history',
    spawnProcess,
    emptyResult: () => {
      throw new Error('Hermes history process was not started.')
    },
    decode: decodeHermesResponse
  })
  const onAbort = () => {
    void runtime.abort()
  }
  signal?.addEventListener('abort', onAbort, { once: true })
  try {
    await runtime.write(`${JSON.stringify(payload)}\n`)
    signal?.throwIfAborted()
    const response = await runtime.finalize()
    if (response.kind === 'hermesError') {
      throw new Error(response.message)
    }
    return response
  } catch (error) {
    await runtime.abort()
    throw error
  } finally {
    signal?.removeEventListener('abort', onAbort)
  }
}

export async function readHermesChatTranscriptViaRust(
  args: { dbPath: string; sessionId: string },
  signal?: AbortSignal,
  spawnProcess?: PipedProcessSpawner
): Promise<NativeChatMessage[] | null> {
  const response = await runHermesRequest(
    { kind: 'hermesHistory', dbPath: args.dbPath, sessionId: args.sessionId },
    signal,
    spawnProcess
  )
  if (response.kind !== 'hermesHistory') {
    throw new Error('Invalid Rust Hermes history response.')
  }
  return response.messages
}

export async function hasHermesSessionViaRust(
  args: { dbPath: string; sessionId: string },
  signal?: AbortSignal,
  spawnProcess?: PipedProcessSpawner
): Promise<boolean> {
  const response = await runHermesRequest(
    { kind: 'hermesExists', dbPath: args.dbPath, sessionId: args.sessionId },
    signal,
    spawnProcess
  )
  if (response.kind !== 'hermesExists') {
    throw new Error('Invalid Rust Hermes exists response.')
  }
  return response.exists
}
