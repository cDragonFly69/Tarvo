import { describe, expect, it } from 'vitest'
import {
  atomicReplacementPlan,
  appleScriptQuitArguments,
  hasRunningTavroProcess,
  installSafely,
  isTavroProcessCommand,
  validateTimeoutMs
} from '../../../../scripts/install-macos-app-safely.mjs'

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
    expect(isTavroProcessCommand('/Applications/Other.app/Contents/MacOS/Tavro')).toBe(false)
    expect(isTavroProcessCommand('/Applications/Tavro.app/Contents/MacOS/Tavro-helper')).toBe(false)
    expect(isTavroProcessCommand('ps -axo /Applications/Tavro.app/Contents/MacOS/Tavro')).toBe(
      false
    )
  })
  it('validates timeout bounds and finiteness', () => {
    expect(validateTimeoutMs(100)).toBe(100)
    expect(() => validateTimeoutMs(0)).toThrow('timeoutMs must be an integer')
    expect(() => validateTimeoutMs(1.5)).toThrow('timeoutMs must be an integer')
    expect(() => validateTimeoutMs(Number.POSITIVE_INFINITY)).toThrow(
      'timeoutMs must be an integer'
    )
    expect(() => validateTimeoutMs(300_001)).toThrow('timeoutMs must be an integer')
  })
  it('passes the application name as an AppleScript argv value', () => {
    const args = appleScriptQuitArguments('/Applications/Tavro "quoted".app')
    expect(args.slice(0, 6)).toEqual([
      '-e',
      'on run argv',
      '-e',
      'tell application (item 1 of argv) to quit',
      '-e',
      'end run'
    ])
    expect(args[6]).toBe('Tavro "quoted"')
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
