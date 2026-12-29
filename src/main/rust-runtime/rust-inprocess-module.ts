import { readFile } from 'node:fs/promises'
import { errorMessage } from '../../shared/errors/error-message'
import { resolveRustInprocessModulePath } from './rust-runtime-path'

/** A large phone frame grows the module's memory for good; past this, start over with a fresh one. */
const MAX_RETAINED_MEMORY_BYTES = 64 * 1024 * 1024

type InprocessExports = {
  memory: WebAssembly.Memory
  tavro_alloc: (length: number) => number
  tavro_free: (pointer: number, length: number) => void
  tavro_call: (pointer: number, length: number) => bigint
}

export class RustInprocessError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'RustInprocessError'
  }
}

type InprocessState = {
  compiled: WebAssembly.Module | null
  loading: Promise<void> | null
  instance: InprocessExports | null
}

declare global {
  var __tavroRustInprocess: InprocessState | undefined
}

// On globalThis so every bundled copy of this file shares what startup loaded.
const state = (globalThis.__tavroRustInprocess ??= {
  compiled: null,
  loading: null,
  instance: null
})

/** Call once before the first `callRustInprocess`; repeated calls share one load and a failure can be retried. */
export async function loadRustInprocessModule(path?: string): Promise<void> {
  if (state.compiled) {
    return
  }
  state.loading ??= readFile(path ?? resolveRustInprocessModulePath())
    .then((bytes) => WebAssembly.compile(bytes))
    .then((module) => {
      state.compiled = module
    })
    .finally(() => {
      state.loading = null
    })
  await state.loading
}

/** For startup paths that must continue; later calls then fail with a clear error. */
export async function loadRustInprocessModuleOrWarn(affected: string): Promise<void> {
  try {
    await loadRustInprocessModule()
  } catch (error) {
    console.error(`[rust-inprocess] ${affected} will not work:`, errorMessage(error))
  }
}

function currentInstance(): InprocessExports {
  if (!state.compiled) {
    throw new RustInprocessError('the in-process Rust module is not loaded')
  }
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: crates/tavro-inprocess exports exactly these symbols.
  state.instance ??= new WebAssembly.Instance(state.compiled).exports as unknown as InprocessExports
  return state.instance
}

/** Runs one pure `tavro-rust` subcommand on this thread and returns its stdout. */
export function callRustInprocess(command: string, input: string): string {
  const wasm = currentInstance()
  const request = Buffer.from(`${command}\n${input}`, 'utf8')
  let failed = false
  let text: string
  try {
    const pointer = wasm.tavro_alloc(request.length)
    new Uint8Array(wasm.memory.buffer, pointer, request.length).set(request)
    const packed = wasm.tavro_call(pointer, request.length)
    wasm.tavro_free(pointer, request.length)
    const responsePointer = Number(packed >> 32n)
    const responseLength = Number(packed & 0xffff_ffffn)
    const response = Buffer.from(wasm.memory.buffer, responsePointer, responseLength)
    failed = response[0] !== 0
    text = response.toString('utf8', 1)
    wasm.tavro_free(responsePointer, responseLength)
  } catch (error) {
    // A trap can leave the heap half-written, so never reuse the instance.
    state.instance = null
    throw new RustInprocessError(errorMessage(error))
  } finally {
    request.fill(0)
  }
  if (wasm.memory.buffer.byteLength > MAX_RETAINED_MEMORY_BYTES) {
    state.instance = null
  }
  if (failed) {
    throw new RustInprocessError(text)
  }
  return text
}
