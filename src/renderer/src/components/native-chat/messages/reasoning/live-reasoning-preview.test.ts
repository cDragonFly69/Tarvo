import { describe, expect, it } from 'vitest'
import { liveReasoningPreview } from './live-reasoning-preview'

describe('liveReasoningPreview', () => {
  it('extracts the latest non-empty markdown-stripped line', () => {
    expect(
      liveReasoningPreview('# Plan\n\n- Inspect **network-forwarding.ts**\n- Check `keepAlive`\n')
    ).toBe('Check keepAlive')
    expect(liveReasoningPreview('   \n\n  ')).toBe('')
  })
})
