import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { runProcessSync } from '@tavro/process-host'
import { resolveRustRuntimePath, rustRuntimeBinaryName } from '../../rust-runtime/rust-runtime-path'
import { readPrimedDesktopStartupHandshake } from '../../rust-runtime/rust-desktop-startup-handshake-client'

const WINDOW_BOUNDS_BRIDGE_TIMEOUT_MS = 5_000
const WINDOW_BOUNDS_BRIDGE_MAX_OUTPUT_BYTES = 1024 * 1024

export type WindowRect = {
  x: number
  y: number
  width: number
  height: number
}

export type DisplayWorkArea = {
  x: number
  y: number
  width: number
  height: number
}

export type WindowSize = {
  width: number
  height: number
}

export type PersistedWindowBoundsDecision = {
  valid: boolean
  reason?: string
  bounds?: WindowRect
}

export type ResolvedWindowBounds = {
  bounds: WindowRect
  usedSavedBounds: boolean
  clamped: boolean
  discardedReason?: string
}

export class WindowBoundsRustUnavailableError extends Error {
  readonly code = 'WINDOW_BOUNDS_RUST_UNAVAILABLE'

  constructor(detail: string) {
    super(`tavro-rust desktop-window-bounds is unavailable: ${detail}`)
    this.name = 'WindowBoundsRustUnavailableError'
  }
}

export function resolveWindowBoundsRustExecutable(executable?: string): string {
  if (executable) {
    return executable
  }
  try {
    return resolveRustRuntimePath()
  } catch {
    return join(
      process.cwd(),
      'native/tavro-rust/.build',
      `${process.platform}-${process.arch}`,
      rustRuntimeBinaryName()
    )
  }
}

type WindowBoundsResponse = {
  ok: boolean
  error?: string
  visible?: boolean
  clampedRect?: WindowRect
  clamped?: boolean
  persisted?: PersistedWindowBoundsDecision
  resolved?: ResolvedWindowBounds
}

export function invokeWindowBoundsSync(
  payload: Record<string, unknown>,
  executable?: string
): WindowBoundsResponse {
  const primed = readPrimedDesktopStartupHandshake('window-bounds', payload)
  if (primed) {
    if (primed.ok === false) {
      throw new WindowBoundsRustUnavailableError(
        typeof primed.error === 'string' ? primed.error : 'primed response failed'
      )
    }
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: primed response came from the same Rust desktop-window-bounds handler.
    return primed as unknown as WindowBoundsResponse
  }
  const binaryPath = resolveWindowBoundsRustExecutable(executable)
  if (!existsSync(binaryPath)) {
    throw new WindowBoundsRustUnavailableError(`binary not found at ${binaryPath}`)
  }

  let result
  try {
    result = runProcessSync({
      program: binaryPath,
      args: ['desktop-window-bounds'],
      input: `${JSON.stringify(payload)}\n`,
      timeoutMs: WINDOW_BOUNDS_BRIDGE_TIMEOUT_MS,
      maxOutputBytes: WINDOW_BOUNDS_BRIDGE_MAX_OUTPUT_BYTES
    })
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error)
    throw new WindowBoundsRustUnavailableError(`failed to launch (${binaryPath}): ${detail}`)
  }

  if (result.timedOut) {
    throw new WindowBoundsRustUnavailableError('process timed out')
  }

  const stdout = result.stdout.trim()
  if (result.code !== 0 || !stdout) {
    const stderr = result.stderr.trim()
    throw new WindowBoundsRustUnavailableError(
      stderr || `exited with status ${String(result.code)}`
    )
  }

  let parsed: WindowBoundsResponse
  try {
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: Rust desktop-window-bounds emits WindowBoundsResponse JSON.
    parsed = JSON.parse(stdout) as WindowBoundsResponse
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error)
    throw new WindowBoundsRustUnavailableError(`invalid JSON response: ${detail}`)
  }

  if (!parsed.ok) {
    throw new WindowBoundsRustUnavailableError(parsed.error ?? 'unknown Rust error')
  }
  return parsed
}

export function rustRectHasVisibleAreaOnAnyDisplay(
  rect: WindowRect,
  minVisibleWidth: number,
  minVisibleHeight: number,
  displays: readonly DisplayWorkArea[],
  executable?: string
): boolean {
  const res = invokeWindowBoundsSync(
    {
      op: 'has_visible_area',
      rect,
      minVisibleWidth,
      minVisibleHeight,
      displays
    },
    executable
  )
  if (typeof res.visible !== 'boolean') {
    throw new WindowBoundsRustUnavailableError('missing visible field in response')
  }
  return res.visible
}

export function rustClampWindowRectToDisplay(
  rect: WindowRect,
  minWidth: number,
  minHeight: number,
  displays: readonly DisplayWorkArea[],
  executable?: string
): { clampedRect: WindowRect; clamped: boolean } {
  const res = invokeWindowBoundsSync(
    {
      op: 'clamp_rect',
      rect,
      minWidth,
      minHeight,
      displays
    },
    executable
  )
  if (!res.clampedRect || typeof res.clamped !== 'boolean') {
    throw new WindowBoundsRustUnavailableError('missing clampedRect in response')
  }
  return { clampedRect: res.clampedRect, clamped: res.clamped }
}

export function rustValidatePersistedWindowBounds(
  bounds: WindowRect,
  minWidth: number,
  minHeight: number,
  strictAboveMin = true,
  executable?: string
): PersistedWindowBoundsDecision {
  const res = invokeWindowBoundsSync(
    {
      op: 'validate_persisted',
      bounds,
      minWidth,
      minHeight,
      strictAboveMin
    },
    executable
  )
  if (!res.persisted) {
    throw new WindowBoundsRustUnavailableError('missing persisted decision in response')
  }
  return res.persisted
}

export function rustResolveWindowBounds(
  input: {
    savedBounds: WindowRect | null | undefined
    displays: readonly DisplayWorkArea[]
    primaryWorkArea?: DisplayWorkArea | null
    minWidth: number
    minHeight: number
    strictAboveMin?: boolean
    defaultSize?: WindowSize | null
    clampToDisplay?: boolean
  },
  executable?: string
): ResolvedWindowBounds {
  const res = invokeWindowBoundsSync(
    {
      op: 'resolve_bounds',
      savedBounds: input.savedBounds ?? null,
      displays: input.displays,
      primaryWorkArea: input.primaryWorkArea ?? null,
      minWidth: input.minWidth,
      minHeight: input.minHeight,
      strictAboveMin: input.strictAboveMin ?? true,
      defaultSize: input.defaultSize ?? null,
      clampToDisplay: input.clampToDisplay ?? false
    },
    executable
  )
  if (!res.resolved) {
    throw new WindowBoundsRustUnavailableError('missing resolved bounds in response')
  }
  return res.resolved
}
