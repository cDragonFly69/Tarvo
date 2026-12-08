import { describe, expect, it } from 'vitest'
import { extractProgressPercent } from './agent-cli-update-progress'

describe('extractProgressPercent', () => {
  it('returns the last valid percentage in a chunk and clamps 100% to 99%', () => {
    expect(extractProgressPercent('Downloading 12% ... 48.6%')).toBe(49)
    expect(extractProgressPercent('Extracting 100%')).toBe(99)
    expect(extractProgressPercent('Starting 0%')).toBe(0)
  })

  it('ignores non-percentage or out-of-range numbers', () => {
    expect(extractProgressPercent('Checking for updates...')).toBeNull()
    expect(extractProgressPercent('Progress 150%')).toBeNull()
  })
})
