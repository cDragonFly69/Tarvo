import path from 'node:path'
import { app, ipcMain, type BrowserWindow } from 'electron'
import { statOriginal } from '../filesystem/asar-transparent-fs'

export type AppAsarFingerprint = { ino: number; mtimeMs: number; size: number }
export type AppAsarStatFn = (
  filePath: string
) => Promise<Pick<AppAsarFingerprint, 'ino' | 'mtimeMs' | 'size'>>
export const APP_ASAR_UPDATED_CHANNEL = 'app:asarUpdated'
export const APP_ASAR_RELAUNCH_CHANNEL = 'app:relaunchForUpdatedBundle'
export const APP_ASAR_STATE_CHANNEL = 'app:getAsarUpdatedState'
const MODULE_FAILURE = /Cannot find module ['"]\.\/chunks\//
const ASAR_FAILURE = /app\.asar\/out\/main\//
let guardInstalled = false
let bundleUpdated = false

export function getAppAsarUpdatedState(): boolean {
  return bundleUpdated
}

export function isAppBundleFailure(message: unknown): boolean {
  return typeof message === 'string' && (MODULE_FAILURE.test(message) || ASAR_FAILURE.test(message))
}

export function appAsarFingerprintFromStat(
  stat: Pick<AppAsarFingerprint, 'ino' | 'mtimeMs' | 'size'>
): AppAsarFingerprint {
  return { ino: Number(stat.ino), mtimeMs: Number(stat.mtimeMs), size: Number(stat.size) }
}

function isValidAppAsarFingerprint(fp: AppAsarFingerprint | null): fp is AppAsarFingerprint {
  return (
    fp !== null &&
    Number.isFinite(fp.ino) &&
    Number.isFinite(fp.mtimeMs) &&
    Number.isFinite(fp.size)
  )
}

export function appAsarFingerprintChanged(
  initial: AppAsarFingerprint | null,
  current: AppAsarFingerprint | null
): boolean {
  return (
    isValidAppAsarFingerprint(initial) &&
    isValidAppAsarFingerprint(current) &&
    (initial.ino !== current.ino ||
      initial.mtimeMs !== current.mtimeMs ||
      initial.size !== current.size)
  )
}

export function resolveAppAsarPath(resourcesPath = process.resourcesPath): string {
  return path.join(resourcesPath, 'app.asar')
}

export async function readAppAsarFingerprint(
  filePath: string,
  stat: AppAsarStatFn = statOriginal
): Promise<AppAsarFingerprint | null> {
  try {
    const fingerprint = appAsarFingerprintFromStat(await stat(filePath))
    return isValidAppAsarFingerprint(fingerprint) ? fingerprint : null
  } catch {
    return null
  }
}

type GuardOptions = {
  getWindow: () => BrowserWindow | null
  asarPath?: string
  throttleMs?: number
  now?: () => number
  stat?: AppAsarStatFn
}

export function installAppAsarIntegrityGuard(options: GuardOptions): () => void {
  if (!app.isPackaged || guardInstalled) {
    return () => {}
  }
  guardInstalled = true
  bundleUpdated = false
  let disposed = false
  const asarPath = options.asarPath ?? resolveAppAsarPath()
  const throttleMs = options.throttleMs ?? 5_000
  const now = options.now ?? Date.now
  const statFn = options.stat ?? statOriginal
  let initial: AppAsarFingerprint | null = null
  let lastCheck = -Infinity
  let checkInFlight: Promise<void> | null = null
  let initialReady: Promise<void>
  const check = async (force = false): Promise<void> => {
    const timestamp = now()
    if (!force && timestamp - lastCheck < throttleMs) {
      return
    }
    if (checkInFlight) {
      return checkInFlight
    }
    lastCheck = timestamp
    checkInFlight = (async () => {
      await initialReady
      if (disposed || !isValidAppAsarFingerprint(initial)) {
        return
      }
      const current = await readAppAsarFingerprint(asarPath, statFn)
      if (disposed) {
        return
      }
      if (appAsarFingerprintChanged(initial, current) && !bundleUpdated) {
        bundleUpdated = true
      }
      if (bundleUpdated) {
        const window = options.getWindow()
        if (window && !window.isDestroyed()) {
          window.webContents.send(APP_ASAR_UPDATED_CHANNEL)
        }
      }
    })().finally(() => {
      checkInFlight = null
    })
    return checkInFlight
  }
  initialReady = readAppAsarFingerprint(asarPath, statFn).then((fingerprint) => {
    initial = fingerprint
  })
  const focusListener = (): void => {
    void check()
  }
  const processListener = (
    _event: Electron.Event,
    details: { name?: string; serviceName?: string; reason?: string; type?: string }
  ): void => {
    const identity = [details.name, details.serviceName].filter(
      (value) => typeof value === 'string' && value.length > 0
    )
    const failure =
      details.reason === 'crashed' || details.reason === 'oom' || details.reason === 'killed'
    if (failure && identity.some(isAppBundleFailure)) {
      void check(true)
    }
  }
  const uncaughtListener = (error: unknown): void => {
    if (isAppBundleFailure(error instanceof Error ? error.message : String(error))) {
      void check(true)
    }
  }
  const rejectionListener = (reason: unknown): void => {
    if (isAppBundleFailure(reason instanceof Error ? reason.message : String(reason))) {
      void check(true)
    }
  }
  app.on('browser-window-focus', focusListener)
  app.on('child-process-gone', processListener)
  process.on('uncaughtExceptionMonitor', uncaughtListener)
  process.on('unhandledRejection', rejectionListener)
  return () => {
    disposed = true
    app.off('browser-window-focus', focusListener)
    app.off('child-process-gone', processListener)
    process.off('uncaughtExceptionMonitor', uncaughtListener)
    process.off('unhandledRejection', rejectionListener)
    guardInstalled = false
    bundleUpdated = false
  }
}

export function registerAppAsarStateHandler(): () => void {
  ipcMain.handle(APP_ASAR_STATE_CHANNEL, () => bundleUpdated)
  return () => ipcMain.removeHandler(APP_ASAR_STATE_CHANNEL)
}

export function registerAppAsarRelaunchHandler(onRelaunch: () => Promise<void> | void): () => void {
  const handler = (): Promise<void> | void => onRelaunch()
  ipcMain.handle(APP_ASAR_RELAUNCH_CHANNEL, handler)
  return () => ipcMain.removeHandler(APP_ASAR_RELAUNCH_CHANNEL)
}
