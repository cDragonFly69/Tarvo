import { describe, expect, it, vi } from 'vitest'

vi.mock('electron', () => ({
  app: { isPackaged: false, on: vi.fn(), off: vi.fn() },
  ipcMain: { handle: vi.fn(), removeHandler: vi.fn() }
}))

import {
  appAsarFingerprintChanged,
  appAsarFingerprintFromStat,
  isAppBundleFailure
} from './app-asar-integrity'

describe('app.asar integrity', () => {
  it('compares inode, mtime, and size', () => {
    const base = appAsarFingerprintFromStat({ ino: 1, mtimeMs: 2, size: 3 })
    expect(appAsarFingerprintChanged(base, { ...base })).toBe(false)
    expect(appAsarFingerprintChanged(base, { ...base, size: 4 })).toBe(true)
    expect(appAsarFingerprintChanged(base, { ...base, ino: 4 })).toBe(true)
  })
  it('recognizes stale chunk and app.asar module errors', () => {
    expect(isAppBundleFailure("Error: Cannot find module './chunks/abc.js'")).toBe(true)
    expect(isAppBundleFailure('failed loading app.asar/out/main/index.js')).toBe(true)
    expect(isAppBundleFailure('Cannot find module unrelated')).toBe(false)
  })
})
