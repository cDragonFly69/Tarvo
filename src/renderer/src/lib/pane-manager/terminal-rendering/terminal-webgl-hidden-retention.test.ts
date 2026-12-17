import { beforeEach, describe, expect, it, vi } from 'vitest'

const disposeWebgl = vi.hoisted(() => vi.fn())
vi.mock('./pane-webgl-renderer', () => ({ disposeWebgl }))

import {
  MAX_RETAINED_HIDDEN_WEBGL_CONTEXTS,
  releaseRetainedHiddenWebgl,
  retainedHiddenWebglOwnerCount,
  tryRetainHiddenPanesWebgl
} from './terminal-webgl-hidden-retention'

type FakePane = { webglAddon: object | null } & Record<string, unknown>

function retain(panes: FakePane[]): boolean {
  return tryRetainHiddenPanesWebgl({}, () => panes as never)
}

beforeEach(() => {
  disposeWebgl.mockClear()
  releaseRetainedHiddenWebgl()
})

describe('hidden terminal WebGL retention', () => {
  it('caps retained hidden contexts at two and evicts the least recently hidden owner', () => {
    expect(MAX_RETAINED_HIDDEN_WEBGL_CONTEXTS).toBe(2)
    const firstPanes = [{ webglAddon: {} }, { webglAddon: {} }]
    const secondPanes = [{ webglAddon: {} }]
    expect(retain(firstPanes)).toBe(true)
    expect(retain(secondPanes)).toBe(true)
    expect(retainedHiddenWebglOwnerCount()).toBe(1)
    expect(disposeWebgl).toHaveBeenCalledTimes(2)
    expect(disposeWebgl).toHaveBeenCalledWith(firstPanes[0])
    expect(disposeWebgl).toHaveBeenCalledWith(firstPanes[1])
  })

  it('disposes every retained hidden context on idle release', () => {
    const panes = [{ webglAddon: {} }]
    expect(retain(panes)).toBe(true)
    disposeWebgl.mockClear()
    releaseRetainedHiddenWebgl()
    expect(retainedHiddenWebglOwnerCount()).toBe(0)
    expect(disposeWebgl).toHaveBeenCalledTimes(1)
    expect(disposeWebgl).toHaveBeenCalledWith(panes[0])
  })
})
