import { describe, expect, it } from 'vitest'
import {
  createProgressPercentReader,
  emitAgentCliUpdateProgress,
  extractProgressPercent,
  onAgentCliUpdateProgress
} from './agent-cli-update-progress'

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

describe('createProgressPercentReader', () => {
  it('joins a percentage split across chunks of the same stream', () => {
    const reader = createProgressPercentReader()
    expect(reader.read('Downloading 4')).toBeNull()
    expect(reader.read('8%\r')).toBe(48)
    expect(reader.read('\rDownloading 6')).toBeNull()
    expect(reader.read('1%')).toBe(61)
  })

  it('keeps stdout and stderr carries independent', () => {
    const stdout = createProgressPercentReader()
    const stderr = createProgressPercentReader()
    expect(stdout.read('stdout 4')).toBeNull()
    expect(stderr.read('2%')).toBe(2)
    expect(stdout.read('8%')).toBe(48)
  })

  it('handles a decimal split and does not reuse a completed percent', () => {
    const reader = createProgressPercentReader()
    expect(reader.read('Downloading 12.')).toBeNull()
    expect(reader.read('5% done')).toBe(13)
    expect(reader.read('Installing...')).toBeNull()
  })
})

describe('emitAgentCliUpdateProgress', () => {
  it('forwards rounded byte progress alongside the stage', () => {
    const events: unknown[] = []
    const stop = onAgentCliUpdateProgress((event) => events.push(event))
    try {
      emitAgentCliUpdateProgress({
        agent: 'antigravity',
        percent: 42.4,
        stage: 'downloading',
        downloadedBytes: 12_345_678.6,
        totalBytes: 20_000_000.2
      })
    } finally {
      stop()
    }
    expect(events).toEqual([
      {
        agent: 'antigravity',
        percent: 42,
        stage: 'downloading',
        downloadedBytes: 12_345_679,
        totalBytes: 20_000_000
      }
    ])
  })
})
