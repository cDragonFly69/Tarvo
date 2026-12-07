import { randomBytes } from 'node:crypto'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { Cookies } from 'electron'
import type {
  CodeServerCommand,
  CodeServerOpenRequest,
  CodeServerSession,
  CodeServerState
} from '../../shared/code-workbench/code-server-api'
import { createCodeExtensionBridge, type CodeExtensionBridge } from './code-server-extension-bridge'
import {
  CODE_SERVER_VERSION,
  codeServerEnvironment,
  prepareCodeRuntime,
  type CodeRuntimePaths
} from './code-server-runtime'
import { installCodeAuthCookie, loginCodeServer } from './code-server-auth'
import { startCodeServerProcess, type CodeServerProcess } from './code-server-process'
import { installCodeBridge } from './code-server-install-bridge'
import { readCodeServerPort, rememberCodeServerOrigin } from './code-server-origin'

export class ManagedCodeSession {
  readonly controller = new AbortController()
  state: CodeServerState
  readonly opened: Promise<CodeServerSession>
  origin: string | null = null
  exposed = false
  private bridge: CodeExtensionBridge | undefined
  private server: CodeServerProcess | undefined
  private removeCookie: (() => Promise<void>) | undefined
  private shutdown: Promise<void> | undefined
  private socketDirectory: string | undefined

  constructor(
    readonly input: CodeServerOpenRequest,
    private readonly paths: CodeRuntimePaths,
    private readonly cookies: Pick<Cookies, 'set' | 'get' | 'remove'>,
    private readonly publish: (state: CodeServerState) => void,
    private readonly onOpenFolder: (path: string) => void
  ) {
    this.state = {
      sessionId: input.sessionId,
      root: input.root,
      phase: 'starting',
      dirtyCount: null
    }
    this.publish({ ...this.state })
    this.opened = this.start().catch(async (error: unknown) => {
      this.update({
        phase: 'failed',
        dirtyCount: this.exposed ? null : 0,
        error: error instanceof Error ? error.message : 'Code startup failed.'
      })
      await this.releaseResources()
      throw error
    })
  }

  private update(change: Partial<CodeServerState>): void {
    this.state = { ...this.state, ...change }
    this.publish({ ...this.state })
  }

  notice(message: string): void {
    this.update({ error: message })
  }

  private async start(): Promise<CodeServerSession> {
    const { signal } = this.controller
    const runtime = await prepareCodeRuntime(this.paths, this.input.root, this.input.dark)
    signal.throwIfAborted()
    const [, socketDirectory, bridge] = await Promise.all([
      installCodeBridge(runtime, this.paths.extensionDirectory, signal),
      mkdtemp(join(tmpdir(), 'dravion-code-')),
      createCodeExtensionBridge(
        this.input.root,
        (state) => {
          if (!signal.aborted && this.state.phase !== 'failed') {
            this.update({
              phase: state.dirtyCount === null ? 'unresponsive' : 'ready',
              dirtyCount: state.dirtyCount,
              dirtyFiles: state.dirtyFiles,
              error: state.error
            })
          }
        },
        (path) => {
          if (!signal.aborted && this.state.phase === 'ready') {
            this.onOpenFolder(path)
          }
        }
      )
    ])
    this.socketDirectory = socketDirectory
    this.bridge = bridge
    signal.throwIfAborted()
    const port = await readCodeServerPort(runtime.userDataDirectory)
    signal.throwIfAborted()
    const password = randomBytes(32).toString('hex')
    this.server = startCodeServerProcess(
      runtime,
      this.input.root,
      codeServerEnvironment(
        process.env,
        password,
        this.bridge.url,
        this.input.sessionId,
        this.input.root
      ),
      signal,
      () =>
        this.update({
          phase: 'failed',
          dirtyCount: this.exposed ? null : 0,
          dirtyFiles: undefined,
          error: 'The local Code server stopped unexpectedly.'
        }),
      this.input.sessionId,
      join(this.socketDirectory, 'session.sock'),
      port
    )
    this.origin = await this.server.ready
    signal.throwIfAborted()
    await rememberCodeServerOrigin(runtime.userDataDirectory, this.origin)
    signal.throwIfAborted()
    const cookie = await loginCodeServer(this.origin, password, signal)
    signal.throwIfAborted()
    this.removeCookie = await installCodeAuthCookie(this.cookies, this.origin, cookie)
    signal.throwIfAborted()
    const url = new URL('/', this.origin)
    url.searchParams.set('folder', this.input.root)
    this.exposed = true
    this.bridge.expectConnection()
    return {
      sessionId: this.input.sessionId,
      root: this.input.root,
      url: url.href,
      runtimeVersion: CODE_SERVER_VERSION
    }
  }

  command(command: CodeServerCommand): Promise<void> {
    if (!this.bridge || this.controller.signal.aborted) {
      return Promise.reject(new Error('The Code workspace is unavailable.'))
    }
    return this.bridge.command(command)
  }

  canReplace(): boolean {
    return !this.exposed || this.state.dirtyCount === 0
  }

  async assertClean(): Promise<void> {
    if (this.exposed) {
      await this.command({ kind: 'assertClean' })
    }
  }

  close(): Promise<void> {
    if (this.shutdown) {
      return this.shutdown
    }
    this.controller.abort()
    this.shutdown = (async () => {
      // Startup may still acquire resources; join it before final release.
      await this.opened.catch(() => {})
      await this.releaseResources()
      this.update({ phase: 'stopped', dirtyCount: null, dirtyFiles: undefined, error: undefined })
    })()
    return this.shutdown
  }

  private async releaseResources(): Promise<void> {
    const results = await Promise.allSettled([
      this.server?.stop(),
      this.bridge?.close(),
      this.removeCookie?.()
    ])
    const failure = results.find((result) => result.status === 'rejected')
    if (failure?.status === 'rejected') {
      throw failure.reason
    }
    if (this.socketDirectory) {
      await rm(this.socketDirectory, { recursive: true, force: true })
    }
  }
}
