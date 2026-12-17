import { describe, expect, it } from 'vitest'
import { buildProcessIndex } from './process-index'
import { bucketElectronMetrics, isRustEngineProcessName } from './app-process-groups'

const MB = 1024 * 1024

function index(
  rows: {
    pid: number
    ppid: number
    memory: number
    privateMemory?: number
    cpu?: number
    name?: string
  }[]
) {
  return buildProcessIndex(
    rows.map((row) => ({
      pid: row.pid,
      ppid: row.ppid,
      cpu: row.cpu ?? 0,
      memory: row.memory,
      ...(row.privateMemory === undefined ? {} : { privateMemory: row.privateMemory }),
      ...(row.name === undefined ? {} : { name: row.name })
    })),
    null,
    'rss'
  )
}

describe('app process group breakdown', () => {
  it('separates GPU, background services and Rust engines inside other', () => {
    const processIndex = index([
      { pid: 100, ppid: 1, memory: 300 * MB, privateMemory: 250 * MB, name: 'Tavro' },
      { pid: 101, ppid: 100, memory: 200 * MB, privateMemory: 180 * MB, name: 'Dravion Helper' },
      {
        pid: 102,
        ppid: 100,
        memory: 400 * MB,
        privateMemory: 350 * MB,
        name: 'Dravion Helper (Renderer)'
      },
      { pid: 103, ppid: 100, memory: 70 * MB, privateMemory: 60 * MB, name: 'Dravion Helper' },
      { pid: 104, ppid: 100, memory: 10 * MB, privateMemory: 8 * MB, name: 'Dravion Helper' },
      { pid: 105, ppid: 100, memory: 12 * MB, privateMemory: 11 * MB, name: 'tavro-rust' },
      { pid: 106, ppid: 100, memory: 22 * MB, privateMemory: 20 * MB, name: 'tavro-rust' },
      { pid: 107, ppid: 100, memory: 5 * MB, privateMemory: 4 * MB, name: 'bash' },
      { pid: 108, ppid: 100, memory: 9 * MB, privateMemory: 7 * MB, name: 'tavro-rust' },
      { pid: 200, ppid: 1, memory: 30 * MB, privateMemory: 25 * MB, name: 'tavro-rust' }
    ])
    const buckets = bucketElectronMetrics(processIndex, new Set([108]), {
      mainPid: 100,
      daemonPid: 200,
      metrics: [
        { pid: 100, type: 'Browser', cpu: { percentCPUUsage: 5 } },
        { pid: 101, type: 'GPU', cpu: { percentCPUUsage: 2 } },
        { pid: 102, type: 'Tab', cpu: { percentCPUUsage: 7 } },
        { pid: 103, type: 'Utility', cpu: { percentCPUUsage: 1 } },
        { pid: 104, type: 'Utility', cpu: { percentCPUUsage: 0.5 } }
      ]
    })

    expect(buckets.main).toEqual({ cpu: 5, memory: 300 * MB, privateMemory: 250 * MB })
    expect(buckets.renderer).toEqual({ cpu: 7, memory: 400 * MB, privateMemory: 350 * MB })
    expect(buckets.gpu).toEqual({ cpu: 2, memory: 200 * MB, privateMemory: 180 * MB })
    expect(buckets.backgroundServices).toEqual({
      cpu: 1.5,
      memory: 80 * MB,
      privateMemory: 68 * MB
    })
    expect(buckets.rustEngines).toEqual({
      cpu: 0,
      memory: 64 * MB,
      privateMemory: 56 * MB
    })
    expect(buckets.other).toEqual({
      cpu: 3.5,
      memory: 344 * MB,
      privateMemory: 304 * MB
    })
    expect(buckets.memory).toBe(1044 * MB)
  })

  it('matches only the Rust runtime executable name', () => {
    expect(isRustEngineProcessName('tavro-rust')).toBe(true)
    expect(isRustEngineProcessName('TAVRO-RUST')).toBe(true)
    expect(isRustEngineProcessName('tavro-rust-helper')).toBe(false)
    expect(isRustEngineProcessName(undefined)).toBe(false)
  })
})
