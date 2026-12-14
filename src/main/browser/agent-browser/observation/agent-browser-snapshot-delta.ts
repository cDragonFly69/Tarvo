import type { BrowserActionEffects } from '../../../../shared/browser/runtime/runtime-browser-contracts'
import { rustReadPageChange } from '../../rust-browser-policy-client'

type PageChange = Exclude<BrowserActionEffects['page'], undefined>

/** agent-browser 0.39's `snapshot --delta` reply as the lines that changed, within PAGE_CHARS. */
export function readPageChange(reply: unknown): PageChange | undefined {
  const result = rustReadPageChange(reply)
  if (!result) {
    return undefined
  }
  if (result.kind === 'unchanged') {
    return 'unchanged'
  }
  return {
    lines: result.lines ?? [],
    removedLines: result.removedLines,
    full: result.full,
    truncated: result.truncated
  }
}
