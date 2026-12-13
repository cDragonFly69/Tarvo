import { RustNdjsonWorker } from '../../rust-runtime/rust-ndjson-worker'

export type ProducerAction = 'none' | 'pause' | 'resume'
export type PauseSource = 'client' | 'stream'

export type ScrollbackStats = {
  maxBytes: number
  retainedBytes: number
  totalBytesWritten: number
  droppedBytes: number
  truncated: boolean
  startOffset: number
  endOffset: number
}

export type ScrollbackSlice = {
  data: string
  byteLen: number
  startOffset: number
  endOffset: number
  gapBytes: number
  hasMore: boolean
  retainedBytes: number
  droppedBytes: number
  truncated: boolean
}

export type ProducerPauseTransition = {
  action: ProducerAction
  shedBacklog: boolean
  effectivePaused: boolean
  clientPaused: boolean
  streamBackpressured: boolean
  nextDeadlineMs: number | null
  pendingBytes: number
  watermarkPressured: boolean
}

export type ClientBacklogSnapshot = {
  clientId: string
  queuedChars?: Record<string, number>
  queuedMetadataBytes?: Record<string, number>
  pendingWriteBytes?: Record<string, number>
}

export type BackpressureDecision = {
  pressured: boolean
  totalBytes: number
  pauseSessions: string[]
  resumeSessions: string[]
  pausedSessions: string[]
  stallReleasedSessions: string[]
}

export type CreatePtyScrollbackSessionParams = {
  sessionId: string
  maxBytes?: number
  highWaterBytes?: number
  lowWaterBytes?: number
  failsafeMs?: number
  stallWatchdogMs?: number
}

export type AppendPtyScrollbackParams = {
  sessionId: string
  data: string
  nowMs?: number
  canPauseStream?: boolean
  hasStallHandler?: boolean
}

export type PausePtyProducerParams = {
  sessionId: string
  source?: PauseSource
  canPauseStream?: boolean
  hasStallHandler?: boolean
  nowMs?: number
}

export type EvaluateBackpressureParams = {
  clients?: ClientBacklogSnapshot[]
  droppableSessions?: string[]
  sessionOwners?: Record<string, string>
  globalHighWaterBytes?: number
  globalLowWaterBytes?: number
  sessionHighWaterBytes?: number
  sessionLowWaterBytes?: number
  releaseStalledSession?: string
  clearClientId?: string
  clearAll?: boolean
}

type PtyScrollbackRequestPayload =
  | ({ op: 'create_session' } & CreatePtyScrollbackSessionParams)
  | { op: 'destroy_session'; sessionId: string }
  | ({ op: 'append' } & AppendPtyScrollbackParams)
  | { op: 'read_tail'; sessionId: string; maxBytes?: number }
  | { op: 'read_slice'; sessionId: string; offset: number; maxBytes: number }
  | { op: 'ack_consumed'; sessionId: string; bytes: number }
  | { op: 'clear_scrollback'; sessionId: string }
  | { op: 'resize_limit'; sessionId: string; maxBytes: number }
  | ({ op: 'pause' } & Omit<PausePtyProducerParams, 'nowMs'> & { nowMs: number })
  | { op: 'resume'; sessionId: string; source?: PauseSource }
  | { op: 'tick'; sessionId: string; nowMs: number }
  | { op: 'release'; sessionId: string; resume: boolean }
  | { op: 'stats'; sessionId: string }
  | { op: 'trim_utf8_tail'; data: string; maxBytes: number }
  | ({ op: 'evaluate_backpressure' } & EvaluateBackpressureParams)

type PtyScrollbackResponsePayload = {
  ok?: boolean
  error?: string
  stats?: ScrollbackStats
  slice?: ScrollbackSlice
  flow?: ProducerPauseTransition
  decision?: BackpressureDecision
  data?: string
  byteLen?: number
  truncated?: boolean
  destroyed?: boolean
}

export type RustPtyScrollbackClient = ReturnType<typeof createRustPtyScrollbackClient>

let sharedWorker: RustNdjsonWorker<
  PtyScrollbackRequestPayload,
  PtyScrollbackResponsePayload
> | null = null

function getSharedWorker(): RustNdjsonWorker<
  PtyScrollbackRequestPayload,
  PtyScrollbackResponsePayload
> {
  if (!sharedWorker) {
    sharedWorker = new RustNdjsonWorker<PtyScrollbackRequestPayload, PtyScrollbackResponsePayload>({
      subcommand: 'runtime-pty-scrollback'
    })
  }
  return sharedWorker
}

export function disposeSharedRustPtyScrollbackWorker(): void {
  sharedWorker?.dispose()
  sharedWorker = null
}

function requireField<T>(value: T | undefined, field: string, op: string): T {
  if (value === undefined) {
    throw new Error(`tavro-rust runtime-pty-scrollback (${op}) returned missing field: ${field}`)
  }
  return value
}

export function createRustPtyScrollbackClient(executable?: string) {
  const ownsWorker = executable !== undefined
  const worker = ownsWorker
    ? new RustNdjsonWorker<PtyScrollbackRequestPayload, PtyScrollbackResponsePayload>({
        subcommand: 'runtime-pty-scrollback',
        executable
      })
    : getSharedWorker()

  return {
    async createSession(
      params: CreatePtyScrollbackSessionParams,
      signal?: AbortSignal
    ): Promise<{ stats: ScrollbackStats; flow: ProducerPauseTransition }> {
      const response = await worker.request({ op: 'create_session', ...params }, signal)
      return {
        stats: requireField(response.stats, 'stats', 'create_session'),
        flow: requireField(response.flow, 'flow', 'create_session')
      }
    },

    async destroySession(sessionId: string, signal?: AbortSignal): Promise<boolean> {
      const response = await worker.request({ op: 'destroy_session', sessionId }, signal)
      return requireField(response.destroyed, 'destroyed', 'destroy_session')
    },

    async append(
      params: AppendPtyScrollbackParams,
      signal?: AbortSignal
    ): Promise<{ stats: ScrollbackStats; flow: ProducerPauseTransition }> {
      const response = await worker.request(
        { op: 'append', ...params, nowMs: params.nowMs ?? Date.now() },
        signal
      )
      return {
        stats: requireField(response.stats, 'stats', 'append'),
        flow: requireField(response.flow, 'flow', 'append')
      }
    },

    async readTail(
      sessionId: string,
      maxBytes?: number,
      signal?: AbortSignal
    ): Promise<ScrollbackSlice> {
      const response = await worker.request({ op: 'read_tail', sessionId, maxBytes }, signal)
      return requireField(response.slice, 'slice', 'read_tail')
    },

    async readSlice(
      sessionId: string,
      offset: number,
      maxBytes: number,
      signal?: AbortSignal
    ): Promise<ScrollbackSlice> {
      const response = await worker.request(
        { op: 'read_slice', sessionId, offset, maxBytes },
        signal
      )
      return requireField(response.slice, 'slice', 'read_slice')
    },

    async ackConsumed(
      sessionId: string,
      bytes: number,
      signal?: AbortSignal
    ): Promise<ProducerPauseTransition> {
      const response = await worker.request({ op: 'ack_consumed', sessionId, bytes }, signal)
      return requireField(response.flow, 'flow', 'ack_consumed')
    },

    async clearScrollback(sessionId: string, signal?: AbortSignal): Promise<ScrollbackStats> {
      const response = await worker.request({ op: 'clear_scrollback', sessionId }, signal)
      return requireField(response.stats, 'stats', 'clear_scrollback')
    },

    async resizeLimit(
      sessionId: string,
      maxBytes: number,
      signal?: AbortSignal
    ): Promise<ScrollbackStats> {
      const response = await worker.request({ op: 'resize_limit', sessionId, maxBytes }, signal)
      return requireField(response.stats, 'stats', 'resize_limit')
    },

    async pause(
      params: PausePtyProducerParams,
      signal?: AbortSignal
    ): Promise<ProducerPauseTransition> {
      const response = await worker.request(
        { op: 'pause', ...params, nowMs: params.nowMs ?? Date.now() },
        signal
      )
      return requireField(response.flow, 'flow', 'pause')
    },

    async resume(
      sessionId: string,
      source?: PauseSource,
      signal?: AbortSignal
    ): Promise<ProducerPauseTransition> {
      const response = await worker.request({ op: 'resume', sessionId, source }, signal)
      return requireField(response.flow, 'flow', 'resume')
    },

    async tick(
      sessionId: string,
      nowMs = Date.now(),
      signal?: AbortSignal
    ): Promise<ProducerPauseTransition> {
      const response = await worker.request({ op: 'tick', sessionId, nowMs }, signal)
      return requireField(response.flow, 'flow', 'tick')
    },

    async release(
      sessionId: string,
      resume: boolean,
      signal?: AbortSignal
    ): Promise<ProducerPauseTransition> {
      const response = await worker.request({ op: 'release', sessionId, resume }, signal)
      return requireField(response.flow, 'flow', 'release')
    },

    async getStats(
      sessionId: string,
      signal?: AbortSignal
    ): Promise<{ stats: ScrollbackStats; flow: ProducerPauseTransition }> {
      const response = await worker.request({ op: 'stats', sessionId }, signal)
      return {
        stats: requireField(response.stats, 'stats', 'stats'),
        flow: requireField(response.flow, 'flow', 'stats')
      }
    },

    async trimUtf8Tail(
      data: string,
      maxBytes: number,
      signal?: AbortSignal
    ): Promise<{ data: string; byteLen: number; truncated: boolean }> {
      const response = await worker.request({ op: 'trim_utf8_tail', data, maxBytes }, signal)
      return {
        data: requireField(response.data, 'data', 'trim_utf8_tail'),
        byteLen: requireField(response.byteLen, 'byteLen', 'trim_utf8_tail'),
        truncated: requireField(response.truncated, 'truncated', 'trim_utf8_tail')
      }
    },

    async evaluateBackpressure(
      params: EvaluateBackpressureParams,
      signal?: AbortSignal
    ): Promise<BackpressureDecision> {
      const response = await worker.request({ op: 'evaluate_backpressure', ...params }, signal)
      return requireField(response.decision, 'decision', 'evaluate_backpressure')
    },

    dispose(): void {
      if (ownsWorker) {
        worker.dispose()
      }
    }
  }
}
