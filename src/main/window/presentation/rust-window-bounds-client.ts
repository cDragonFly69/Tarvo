import { callRustInprocess } from '../../rust-runtime/rust-inprocess-module'
import { errorMessage } from '../../../shared/errors/error-message'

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
    super(`tavro-rust desktop-window-bounds failed: ${detail}`)
    this.name = 'WindowBoundsRustUnavailableError'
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

export function invokeWindowBoundsSync(payload: Record<string, unknown>): WindowBoundsResponse {
  let parsed: WindowBoundsResponse
  try {
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: Rust desktop-window-bounds emits WindowBoundsResponse JSON.
    parsed = JSON.parse(
      callRustInprocess('desktop-window-bounds', `${JSON.stringify(payload)}\n`)
    ) as WindowBoundsResponse
  } catch (error) {
    throw new WindowBoundsRustUnavailableError(errorMessage(error))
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
  displays: readonly DisplayWorkArea[]
): boolean {
  const res = invokeWindowBoundsSync({
    op: 'has_visible_area',
    rect,
    minVisibleWidth,
    minVisibleHeight,
    displays
  })
  if (typeof res.visible !== 'boolean') {
    throw new WindowBoundsRustUnavailableError('missing visible field in response')
  }
  return res.visible
}

export function rustClampWindowRectToDisplay(
  rect: WindowRect,
  minWidth: number,
  minHeight: number,
  displays: readonly DisplayWorkArea[]
): { clampedRect: WindowRect; clamped: boolean } {
  const res = invokeWindowBoundsSync({
    op: 'clamp_rect',
    rect,
    minWidth,
    minHeight,
    displays
  })
  if (!res.clampedRect || typeof res.clamped !== 'boolean') {
    throw new WindowBoundsRustUnavailableError('missing clampedRect in response')
  }
  return { clampedRect: res.clampedRect, clamped: res.clamped }
}

export function rustValidatePersistedWindowBounds(
  bounds: WindowRect,
  minWidth: number,
  minHeight: number,
  strictAboveMin = true
): PersistedWindowBoundsDecision {
  const res = invokeWindowBoundsSync({
    op: 'validate_persisted',
    bounds,
    minWidth,
    minHeight,
    strictAboveMin
  })
  if (!res.persisted) {
    throw new WindowBoundsRustUnavailableError('missing persisted decision in response')
  }
  return res.persisted
}

export function rustResolveWindowBounds(input: {
  savedBounds: WindowRect | null | undefined
  displays: readonly DisplayWorkArea[]
  primaryWorkArea?: DisplayWorkArea | null
  minWidth: number
  minHeight: number
  strictAboveMin?: boolean
  defaultSize?: WindowSize | null
  clampToDisplay?: boolean
}): ResolvedWindowBounds {
  const res = invokeWindowBoundsSync({
    op: 'resolve_bounds',
    savedBounds: input.savedBounds ?? null,
    displays: input.displays,
    primaryWorkArea: input.primaryWorkArea ?? null,
    minWidth: input.minWidth,
    minHeight: input.minHeight,
    strictAboveMin: input.strictAboveMin ?? true,
    defaultSize: input.defaultSize ?? null,
    clampToDisplay: input.clampToDisplay ?? false
  })
  if (!res.resolved) {
    throw new WindowBoundsRustUnavailableError('missing resolved bounds in response')
  }
  return res.resolved
}
