import { spawn, type ChildProcess } from 'node:child_process'
import { createServer } from 'node:net'
import { setTimeout as delay } from 'node:timers/promises'
import type { LocalTranslationModelId } from '../../../shared/tavro-tools/chat-translation-contract'

export type LocalRuntimeState = 'stopped' | 'starting' | 'running' | 'sleeping'

export type LocalRuntimeSnapshot = {
  runtimeState: LocalRuntimeState
  activeModelId: LocalTranslationModelId | null
  port: number | null
}

export type LocalRuntimePorts = {
  allocatePort?: () => Promise<number>
  spawnServer?: (binaryPath: string, args: readonly string[]) => ChildProcess
  checkHealth?: (port: number, signal: AbortSignal) => Promise<boolean>
  startupTimeoutMs?: number
  stopGraceMs?: number
  onStateChange?: (snapshot: LocalRuntimeSnapshot) => void
}

async function defaultAllocateLoopbackPort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = createServer()
    server.unref()
    server.once('error', reject)
    server.listen(0, '127.0.0.1', () => {
      const address = server.address()
      const port = typeof address === 'object' && address ? address.port : 0
      server.close((closeErr) => {
        if (closeErr) {
          reject(closeErr)
          return
        }
        if (!port) {
          reject(new Error('无法分配本机服务端口。'))
          return
        }
        resolve(port)
      })
    })
  })
}

async function defaultCheckHealth(port: number, signal: AbortSignal): Promise<boolean> {
  try {
    const response = await fetch(`http://127.0.0.1:${port}/health`, {
      method: 'GET',
      signal: AbortSignal.any([signal, AbortSignal.timeout(1500)])
    })
    await response.body?.cancel()
    return response.ok
  } catch {
    return false
  }
}

export class LocalTranslationRuntime {
  private process: ChildProcess | null = null
  private runtimeState: LocalRuntimeState = 'stopped'
  private activeModelId: LocalTranslationModelId | null = null
  private port: number | null = null
  private startingPromise: Promise<number> | null = null
  private idleTimer: ReturnType<typeof setTimeout> | null = null
  private idleConfig = { enabled: true, minutes: 10 }
  private activeRequests = 0
  private disposed = false

  constructor(private readonly ports: LocalRuntimePorts = {}) {}

  snapshot(): LocalRuntimeSnapshot {
    return {
      runtimeState: this.runtimeState,
      activeModelId: this.activeModelId,
      port: this.port
    }
  }

  configureIdleSleep(enabled: boolean, minutes: number): void {
    this.idleConfig = { enabled, minutes }
    if (!enabled) {
      this.clearIdleTimer()
      return
    }
    if (this.runtimeState === 'running' && this.activeRequests === 0) {
      this.scheduleIdleSleep()
    }
  }

  beginRequest(): void {
    this.activeRequests++
    this.clearIdleTimer()
  }

  endRequest(): void {
    this.activeRequests = Math.max(0, this.activeRequests - 1)
    if (this.activeRequests === 0 && this.runtimeState === 'running') {
      this.scheduleIdleSleep()
    }
  }

  async ensureReady(options: {
    binaryPath: string
    modelPath: string
    modelId: LocalTranslationModelId
    signal?: AbortSignal
  }): Promise<number> {
    if (this.disposed) {
      throw new Error('本机翻译服务正在关闭。')
    }
    options.signal?.throwIfAborted()

    if (
      this.runtimeState === 'running' &&
      this.activeModelId === options.modelId &&
      this.port !== null &&
      this.process &&
      !this.process.killed
    ) {
      this.scheduleIdleSleep()
      return this.port
    }

    if (this.startingPromise && this.activeModelId === options.modelId) {
      return this.startingPromise
    }

    if (this.startingPromise) {
      await this.startingPromise.catch(() => {})
    }

    if (this.process) {
      await this.stopProcess('stopped')
    }

    this.activeModelId = options.modelId
    this.setState('starting')
    const startup = this.startProcess(options)
    this.startingPromise = startup
    try {
      const port = await startup
      this.scheduleIdleSleep()
      return port
    } finally {
      if (this.startingPromise === startup) {
        this.startingPromise = null
      }
    }
  }

  async sleep(): Promise<void> {
    await this.stopProcess('sleeping')
  }

  async stop(): Promise<void> {
    await this.stopProcess('stopped')
  }

  async shutdown(): Promise<void> {
    this.disposed = true
    this.clearIdleTimer()
    await this.stopProcess('stopped')
  }

  private setState(next: LocalRuntimeState): void {
    this.runtimeState = next
    if (next !== 'running' && next !== 'starting') {
      this.port = null
    }
    if (next === 'stopped') {
      this.activeModelId = null
    }
    this.ports.onStateChange?.(this.snapshot())
  }

  private clearIdleTimer(): void {
    if (this.idleTimer !== null) {
      clearTimeout(this.idleTimer)
      this.idleTimer = null
    }
  }

  private scheduleIdleSleep(): void {
    this.clearIdleTimer()
    if (!this.idleConfig.enabled || this.disposed || this.runtimeState !== 'running') {
      return
    }
    const ms = Math.max(1, this.idleConfig.minutes) * 60_000
    this.idleTimer = setTimeout(() => {
      this.idleTimer = null
      if (this.activeRequests === 0 && this.runtimeState === 'running') {
        void this.sleep()
      }
    }, ms)
    this.idleTimer.unref?.()
  }

  private async startProcess(options: {
    binaryPath: string
    modelPath: string
    modelId: LocalTranslationModelId
    signal?: AbortSignal
  }): Promise<number> {
    const allocatePort = this.ports.allocatePort ?? defaultAllocateLoopbackPort
    const port = await allocatePort()
    this.port = port

    const args = [
      '-m',
      options.modelPath,
      '--host',
      '127.0.0.1',
      '--port',
      String(port),
      '-ngl',
      '99',
      '-c',
      '4096',
      '--no-webui'
    ]
    const child = (
      this.ports.spawnServer ??
      ((bin, spawnArgs) =>
        spawn(bin, spawnArgs, {
          stdio: ['ignore', 'ignore', 'pipe'],
          windowsHide: true
        }))
    )(options.binaryPath, args)

    this.process = child
    let exitedEarly = false
    let exitCode: number | null = null
    const onExit = (code: number | null) => {
      exitedEarly = true
      exitCode = code
      if (this.process === child) {
        this.process = null
        if (this.runtimeState === 'running') {
          this.clearIdleTimer()
          this.setState('stopped')
        }
      }
    }
    child.once('exit', onExit)
    child.once('error', () => {
      exitedEarly = true
    })

    const timeoutMs = this.ports.startupTimeoutMs ?? 45_000
    const startupController = new AbortController()
    const timer = setTimeout(() => startupController.abort(new Error('启动超时')), timeoutMs)
    const combined = options.signal
      ? AbortSignal.any([options.signal, startupController.signal])
      : startupController.signal
    const checkHealth = this.ports.checkHealth ?? defaultCheckHealth

    try {
      while (true) {
        if (exitedEarly) {
          throw new Error(
            exitCode !== null
              ? '本机翻译引擎启动失败，请检查模型文件是否完整。'
              : '无法启动本机翻译引擎。'
          )
        }
        if (combined.aborted) {
          throw combined.reason instanceof Error
            ? combined.reason
            : new Error('本机翻译引擎启动已取消。')
        }
        if (await checkHealth(port, combined)) {
          this.setState('running')
          return port
        }
        await delay(150, undefined, { signal: combined }).catch(() => {})
      }
    } catch (error) {
      await this.stopProcess('stopped')
      throw error
    } finally {
      clearTimeout(timer)
    }
  }

  private async stopProcess(targetState: 'stopped' | 'sleeping'): Promise<void> {
    this.clearIdleTimer()
    const child = this.process
    this.process = null
    if (!child || child.killed || child.exitCode !== null) {
      this.setState(targetState)
      return
    }
    const graceMs = this.ports.stopGraceMs ?? 3_000
    await new Promise<void>((resolve) => {
      let settled = false
      const finish = () => {
        if (!settled) {
          settled = true
          clearTimeout(killTimer)
          resolve()
        }
      }
      child.once('exit', finish)
      const killTimer = setTimeout(() => {
        try {
          child.kill('SIGKILL')
        } catch {
          // Process already exited.
        }
        finish()
      }, graceMs)
      killTimer.unref?.()
      try {
        child.kill('SIGTERM')
      } catch {
        finish()
      }
    })
    this.setState(targetState)
  }
}
