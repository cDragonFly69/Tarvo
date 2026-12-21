import { describe, expect, it } from 'vitest'
import {
  atomicReplacementPlan,
  hasRunningTavroProcess,
  installSafely
} from './install-macos-app-safely.mjs'

describe('safe macOS app installer', () => {
  it('recognizes only Tavro main processes and excludes itself', () => {
    expect(
      hasRunningTavroProcess([
        { pid: process.pid, command: '/Applications/Tavro.app/Contents/MacOS/Tavro' }
      ])
    ).toBe(false)
    expect(
      hasRunningTavroProcess([
        { pid: 12, command: '/Applications/Tavro.app/Contents/Resources/helper.js' }
      ])
    ).toBe(false)
    expect(
      hasRunningTavroProcess([{ pid: 12, command: '/Applications/Tavro.app/Contents/MacOS/Tavro' }])
    ).toBe(true)
  })
  it('stages instead of replacing a running application', () => {
    expect(
      atomicReplacementPlan({
        source: '/tmp/new.app',
        appPath: '/Applications/Tavro.app',
        stagingDir: '/tmp/staged.app',
        running: true
      })
    ).toEqual({
      mode: 'staged',
      source: '/tmp/new.app',
      stagingDir: '/tmp/staged.app',
      target: '/tmp/staged.app'
    })
  })
  it('atomically replaces when the application is not running', async () => {
    const calls = []
    const result = await installSafely(
      { source: '/tmp/new.app', appPath: '/Applications/Tavro.app' },
      {
        readRunningProcesses: async () => [],
        copyBundle: async (...args) => calls.push(args)
      }
    )
    expect(result.status).toBe('replaced')
    expect(calls).toEqual([['/tmp/new.app', '/Applications/Tavro.app']])
  })
  it('rejects a missing staged bundle', async () => {
    await expect(
      installSafely({ applyStaged: true, stagingDir: '/tmp/missing.app' })
    ).rejects.toThrow('Missing staged app bundle')
  })
})
