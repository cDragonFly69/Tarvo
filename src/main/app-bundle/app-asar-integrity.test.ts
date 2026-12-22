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

const transparentFs = vi.hoisted(() => ({
  statOriginal: vi.fn()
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

vi.mock('../filesystem/asar-transparent-fs', () => ({
  statOriginal: transparentFs.statOriginal
}))

import {
  APP_ASAR_UPDATED_CHANNEL,
  appAsarFingerprintChanged,
  appAsarFingerprintFromStat,
  getAppAsarUpdatedState,
  installAppAsarIntegrityGuard,
  isAppBundleFailure,
  readAppAsarFingerprint
} from './app-asar-integrity'

async function flushMicrotasks(): Promise<void> {
  await Promise.resolve()
  await Promise.resolve()
  await Promise.resolve()
}

describe('app.asar integrity', () => {
  afterEach(() => {
    electron.isPackaged = true
    electron.listeners.clear()
    electron.appOn.mockClear()
    electron.appOff.mockClear()
    transparentFs.statOriginal.mockReset()
  })

  it('compares inode, mtime, and size and rejects non-finite fingerprints', () => {
    const base = appAsarFingerprintFromStat({ ino: 1, mtimeMs: 2, size: 3 })
    expect(appAsarFingerprintChanged(base, { ...base })).toBe(false)
    expect(appAsarFingerprintChanged(base, { ...base, size: 4 })).toBe(true)
    expect(appAsarFingerprintChanged(base, { ...base, ino: 4 })).toBe(true)
    // Electron virtual ASAR stats can expose NaN/undefined inode; NaN !== NaN must never trigger.
    const virtualStat = appAsarFingerprintFromStat({
      ino: Number.NaN,
      mtimeMs: 2,
      size: 0
    })
    expect(appAsarFingerprintChanged(virtualStat, virtualStat)).toBe(false)
    expect(appAsarFingerprintChanged(null, base)).toBe(false)
    expect(appAsarFingerprintChanged(base, null)).toBe(false)
  })

  it('uses original-fs statOriginal by default and rejects non-finite stats', async () => {
    transparentFs.statOriginal.mockResolvedValueOnce({ ino: 10, mtimeMs: 20, size: 30 })
    await expect(
      readAppAsarFingerprint('/Applications/Tavro.app/Contents/Resources/app.asar')
    ).resolves.toEqual({
      ino: 10,
      mtimeMs: 20,
      size: 30
    })
    expect(transparentFs.statOriginal).toHaveBeenCalledWith(
      '/Applications/Tavro.app/Contents/Resources/app.asar'
    )

    transparentFs.statOriginal.mockResolvedValueOnce({
      ino: undefined as unknown as number,
      mtimeMs: 20,
      size: 0
    })
    await expect(
      readAppAsarFingerprint('/Applications/Tavro.app/Contents/Resources/app.asar')
    ).resolves.toBeNull()
  })

  it('recognizes stale chunk and app.asar module errors', () => {
    expect(isAppBundleFailure("Error: Cannot find module './chunks/abc.js'")).toBe(true)
    expect(isAppBundleFailure('failed loading app.asar/out/main/index.js')).toBe(true)
    expect(isAppBundleFailure('Cannot find module unrelated')).toBe(false)
  })

  it('registers the integrity guard only once and ignores unrelated child exits', async () => {
    transparentFs.statOriginal.mockResolvedValue({ ino: 1, mtimeMs: 2, size: 3 })
    const asarPath = '/tmp/app.asar'
    const guard = installAppAsarIntegrityGuard({ asarPath, getWindow: () => null })
    const duplicate = installAppAsarIntegrityGuard({ asarPath, getWindow: () => null })
    expect(electron.appOn).toHaveBeenCalledTimes(2)
    const listener = electron.listeners.get('child-process-gone')
    listener?.({}, { reason: 'crashed', name: '', serviceName: '' })
    listener?.({}, { reason: 'crashed', name: 'unrelated', serviceName: 'worker' })
    await flushMicrotasks()
    expect(getAppAsarUpdatedState()).toBe(false)
    expect(duplicate).toBeTypeOf('function')
    guard()
  })

  it('does not false-positive on cold start focus or baseline race when app.asar is unchanged', async () => {
    let resolveInitial!: (stat: { ino: number; mtimeMs: number; size: number }) => void
    const stat = vi
      .fn()
      .mockImplementationOnce(
        () =>
          new Promise<{ ino: number; mtimeMs: number; size: number }>((resolve) => {
            resolveInitial = resolve
          })
      )
      .mockResolvedValue({ ino: 101, mtimeMs: 202, size: 303 })

    const send = vi.fn()
    const guard = installAppAsarIntegrityGuard({
      asarPath: '/Applications/Tavro.app/Contents/Resources/app.asar',
      getWindow: () => ({ isDestroyed: () => false, webContents: { send } }) as never,
      stat
    })

    // Focus fires before the initial baseline read has completed.
    electron.listeners.get('browser-window-focus')?.()
    await flushMicrotasks()
    expect(getAppAsarUpdatedState()).toBe(false)
    expect(send).not.toHaveBeenCalled()

    resolveInitial({ ino: 101, mtimeMs: 202, size: 303 })
    await flushMicrotasks()
    expect(getAppAsarUpdatedState()).toBe(false)
    expect(send).not.toHaveBeenCalled()
    guard()
  })

  it('does not false-positive when initial baseline cannot be read', async () => {
    const stat = vi
      .fn()
      .mockRejectedValueOnce(new Error('ENOENT'))
      .mockResolvedValueOnce({ ino: 101, mtimeMs: 202, size: 303 })

    const send = vi.fn()
    const guard = installAppAsarIntegrityGuard({
      asarPath: '/Applications/Tavro.app/Contents/Resources/app.asar',
      getWindow: () => ({ isDestroyed: () => false, webContents: { send } }) as never,
      stat
    })

    await flushMicrotasks()
    electron.listeners.get('browser-window-focus')?.()
    await flushMicrotasks()
    expect(getAppAsarUpdatedState()).toBe(false)
    expect(send).not.toHaveBeenCalled()
    guard()
  })

  it('notifies the renderer only when disk app.asar fingerprint changes after baseline', async () => {
    let time = 10_000
    const stat = vi
      .fn()
      .mockResolvedValueOnce({ ino: 101, mtimeMs: 202, size: 303 })
      .mockResolvedValueOnce({ ino: 999, mtimeMs: 404, size: 505 })

    const send = vi.fn()
    const guard = installAppAsarIntegrityGuard({
      asarPath: '/Applications/Tavro.app/Contents/Resources/app.asar',
      getWindow: () => ({ isDestroyed: () => false, webContents: { send } }) as never,
      now: () => time,
      stat
    })

    await flushMicrotasks()
    time += 10_000
    electron.listeners.get('browser-window-focus')?.()
    await flushMicrotasks()
    expect(getAppAsarUpdatedState()).toBe(true)
    expect(send).toHaveBeenCalledWith(APP_ASAR_UPDATED_CHANNEL)
    guard()
    expect(getAppAsarUpdatedState()).toBe(false)
  })
})
