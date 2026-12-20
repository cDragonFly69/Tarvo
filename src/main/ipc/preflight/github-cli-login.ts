import { spawnProcess } from '@tavro/process-host'
import { isAbsolute } from 'node:path'
import { ipcMain } from 'electron'
import { withConfiguredProxyEnv } from '../../network/configured-proxy-child-env'
import { resolveRustRuntimePath } from '../../rust-runtime/rust-runtime-path'
import { findRunnableLocalCommand } from './preflight-command-exec'
import { buildLocalPreflightEnvAsync } from './preflight-local-env'

const deviceCodeLine = /^[A-Z0-9]{4}-[A-Z0-9]{4}\r?\n$/
const maxDeviceCodeBytes = 11

async function runLogin(signal: AbortSignal, showCode: (code: string) => void): Promise<void> {
  const gh = await findRunnableLocalCommand('gh')
  const env = await buildLocalPreflightEnvAsync()
  signal.throwIfAborted()
  if (gh.status !== 'available' || !isAbsolute(gh.binary)) {
    throw new Error('GitHub CLI executable not found')
  }

  const child = spawnProcess({
    program: resolveRustRuntimePath(),
    args: ['github-cli-login', '--gh-executable', gh.binary],
    env: withConfiguredProxyEnv(env),
    stdio: ['pipe', 'pipe', 'ignore']
  })
  const { stdin, stdout } = child
  if (!stdin || !stdout) {
    child.kill()
    throw new Error('GitHub CLI login pipes unavailable')
  }
  const cancel = (): void => {
    stdin.end()
  }
  signal.addEventListener('abort', cancel, { once: true })
  try {
    await new Promise<void>((resolve, reject) => {
      let line = ''
      let published = false
      stdin.on('error', reject)
      stdout.on('error', reject)
      stdout.on('data', (chunk: Buffer) => {
        if (line.length + chunk.length > maxDeviceCodeBytes) {
          reject(new Error('Invalid GitHub CLI login output'))
          return
        }
        line += chunk.toString('latin1')
        if (!published && !signal.aborted && deviceCodeLine.test(line)) {
          published = true
          try {
            showCode(line.trimEnd())
          } catch (error) {
            reject(error)
          }
        }
      })
      child.once('error', reject)
      child.once('close', (code) => {
        if (code === 0 && published && !signal.aborted) {
          resolve()
        } else {
          reject(new Error('GitHub CLI device authorization did not complete'))
        }
      })
    })
  } finally {
    signal.removeEventListener('abort', cancel)
    cancel()
  }
}

export function registerGitHubCliLoginHandlers(): void {
  let active: { ownerId: number; controller: AbortController } | undefined
  ipcMain.handle('preflight:signInGitHub', async ({ sender, senderFrame }) => {
    if (active || !senderFrame || senderFrame !== sender.mainFrame) {
      return 'failed'
    }
    const controller = new AbortController()
    const cancel = (): void => controller.abort()
    active = { ownerId: sender.id, controller }
    sender.once('destroyed', cancel)
    try {
      await runLogin(controller.signal, (code) => {
        if (!senderFrame.isDestroyed()) {
          senderFrame.send('preflight:githubLoginCode', code)
        }
      })
      return 'connected'
    } catch {
      return controller.signal.aborted ? 'cancelled' : 'failed'
    } finally {
      sender.off('destroyed', cancel)
      active = undefined
    }
  })
  ipcMain.handle('preflight:cancelGitHubLogin', ({ sender, senderFrame }) => {
    if (senderFrame === sender.mainFrame && active?.ownerId === sender.id) {
      active.controller.abort()
    }
  })
}
