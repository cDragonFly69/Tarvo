import {
  createInitialMuxSchedulerState,
  muxClearViaRust,
  muxEnqueueViaRust,
  muxSelectViaRust,
  type RustMuxLaneLimits,
  type RustMuxSchedulerState
} from '../config/rust-remote-ssh-scheduler-bridge'
import type { MultiplexerWriterLane } from './ssh-multiplexer-transport-writer'

export class SshMultiplexerWriterLaneScheduler<T extends object> {
  private state: RustMuxSchedulerState = createInitialMuxSchedulerState()
  private readonly entriesById = new Map<number, T>()
  private nextEntryId = 1

  constructor(
    private readonly limits?: RustMuxLaneLimits,
    private readonly executable?: string
  ) {}

  enqueue(entry: T, lane: MultiplexerWriterLane, bytes = 0): void {
    const id = this.nextEntryId
    const result = muxEnqueueViaRust(this.state, id, lane, bytes, this.limits, this.executable)
    if (!result.admitted) {
      throw new Error(
        result.reason ?? `Multiplexer ${lane} write queue exceeded its bounded capacity`
      )
    }
    this.nextEntryId = id + 1
    this.state = result.state
    this.entriesById.set(id, entry)
  }

  select(): T | undefined {
    const result = muxSelectViaRust(this.state, this.limits, this.executable)
    this.state = result.state
    if (result.selectedId === null) {
      return undefined
    }
    const entry = this.entriesById.get(result.selectedId)
    this.entriesById.delete(result.selectedId)
    return entry
  }

  clear(): T[] {
    const result = muxClearViaRust(this.state, this.executable)
    this.state = result.state
    const cleared: T[] = []
    for (const id of result.clearedIds) {
      const entry = this.entriesById.get(id)
      if (entry !== undefined) {
        cleared.push(entry)
      }
    }
    this.entriesById.clear()
    return cleared
  }
}
