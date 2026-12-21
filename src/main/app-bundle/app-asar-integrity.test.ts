import { afterEach, describe, expect, it, vi } from 'vitest'

const electron = vi.hoisted(() => ({
  isPackaged: true,
  listeners: new Map<string, (...args: unknown[]) => void>(),
  appOn: vi.fn((event: string, listener: (...args: unknown[]) => void) =>
    electron.listeners.set(event, listener)
  ),
  appOff: vi.fn((event: string) => electron.listeners.delete(event)),
  ipcHandle: vi.fn(),
  ipcRemove: vi.fn()
}))

vi.mock('electron', () => ({
  app: {
    get isPackaged() {
      return electron.isPackaged
    },
    on: electron.appOn,
    off: electron.appOff
  },
  ipcMain: { handle: electron.ipcHandle, removeHandler: electron.ipcRemove }
}))

import {
  appAsarFingerprintChanged,
  appAsarFingerprintFromStat,
  installAppAsarIntegrityGuard,
  isAppBundleFailure
} from './app-asar-integrity'

describe('app.asar integrity', () => {
  afterEach(() => {
    electron.isPackaged = true
    electron.listeners.clear()
  })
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
  it('registers the integrity guard only once and ignores unrelated child exits', async () => {
    const asarPath = '/tmp/app.asar'
    const guard = installAppAsarIntegrityGuard({ asarPath, getWindow: () => null })
    const duplicate = installAppAsarIntegrityGuard({ asarPath, getWindow: () => null })
    expect(electron.appOn).toHaveBeenCalledTimes(2)
    const listener = electron.listeners.get('child-process-gone')
    listener?.({}, { reason: 'crashed', name: '', serviceName: '' })
    listener?.({}, { reason: 'crashed', name: 'unrelated', serviceName: 'worker' })
    expect(duplicate).toBeTypeOf('function')
    guard()
  })
})
