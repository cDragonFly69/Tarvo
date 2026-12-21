import { promises as fs } from 'node:fs'
import path from 'node:path'
import { app, ipcMain, type BrowserWindow } from 'electron'

export type AppAsarFingerprint = { ino: number; mtimeMs: number; size: number }
export const APP_ASAR_UPDATED_CHANNEL = 'app:asarUpdated'
export const APP_ASAR_RELAUNCH_CHANNEL = 'app:relaunchForUpdatedBundle'
const MODULE_FAILURE = /Cannot find module ['"]\.\/chunks\//
const ASAR_FAILURE = /app\.asar\/out\/main\//

export function isAppBundleFailure(message: unknown): boolean {
  return typeof message === 'string' && (MODULE_FAILURE.test(message) || ASAR_FAILURE.test(message))
}

export function appAsarFingerprintFromStat(
  stat: Pick<AppAsarFingerprint, 'ino' | 'mtimeMs' | 'size'>
): AppAsarFingerprint {
  return { ino: Number(stat.ino), mtimeMs: Number(stat.mtimeMs), size: Number(stat.size) }
}

export function appAsarFingerprintChanged(
  initial: AppAsarFingerprint | null,
  current: AppAsarFingerprint | null
): boolean {
  return (
    initial !== null &&
    current !== null &&
    (initial.ino !== current.ino ||
      initial.mtimeMs !== current.mtimeMs ||
      initial.size !== current.size)
  )
}

export function resolveAppAsarPath(resourcesPath = process.resourcesPath): string {
  return path.join(resourcesPath, 'app.asar')
}

export async function readAppAsarFingerprint(filePath: string): Promise<AppAsarFingerprint | null> {
  try {
    return appAsarFingerprintFromStat(await fs.stat(filePath))
  } catch {
    return null
  }
}

type GuardOptions = {
  getWindow: () => BrowserWindow | null
  asarPath?: string
  throttleMs?: number
  now?: () => number
}

export function installAppAsarIntegrityGuard(options: GuardOptions): () => void {
  if (!app.isPackaged) {
    return () => {}
  }
  const asarPath = options.asarPath ?? resolveAppAsarPath()
  const throttleMs = options.throttleMs ?? 5_000
  const now = options.now ?? Date.now
  let initial: AppAsarFingerprint | null = null
  let lastCheck = 0
  let checkInFlight: Promise<void> | null = null
  let notified = false
  const check = async (force = false): Promise<void> => {
    const timestamp = now()
    if (!force && timestamp - lastCheck < throttleMs) {
      return
    }
    if (checkInFlight) {
      return checkInFlight
    }
    lastCheck = timestamp
    checkInFlight = readAppAsarFingerprint(asarPath)
      .then((current) => {
        if (appAsarFingerprintChanged(initial, current) && !notified) {
          notified = true
          const window = options.getWindow()
          if (window && !window.isDestroyed()) {
            window.webContents.send(APP_ASAR_UPDATED_CHANNEL)
          }
        }
      })
      .finally(() => {
        checkInFlight = null
      })
    return checkInFlight
  }
  void readAppAsarFingerprint(asarPath).then((fingerprint) => {
    initial = fingerprint
  })
  const focusListener = (): void => {
    void check()
  }
  const processListener = (
    _event: Electron.Event,
    details: { name?: string; serviceName?: string }
  ): void => {
    if (isAppBundleFailure(`${details.name ?? ''} ${details.serviceName ?? ''}`)) {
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
    app.off('browser-window-focus', focusListener)
    app.off('child-process-gone', processListener)
    process.off('uncaughtExceptionMonitor', uncaughtListener)
    process.off('unhandledRejection', rejectionListener)
  }
}

export function registerAppAsarRelaunchHandler(onRelaunch: () => Promise<void> | void): () => void {
  const handler = (): Promise<void> | void => onRelaunch()
  ipcMain.handle(APP_ASAR_RELAUNCH_CHANNEL, handler)
  return () => ipcMain.removeHandler(APP_ASAR_RELAUNCH_CHANNEL)
}
