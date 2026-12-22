import { EventEmitter } from 'node:events'
import type { ChildProcess } from 'node:child_process'
import { mkdtemp, readFile, rm, stat, writeFile, chmod } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, test, vi } from 'vitest'
import { createToolDatabaseFixture } from '../tavro-tool-database.test-fixture'
import { ChatTranslationService } from './chat-translation-service'
import {
  LOCAL_TRANSLATION_MODEL_SPECS,
  localTranslationModelFilePath
} from './local-translation-catalog'
import { LocalTranslationManager } from './local-translation-manager'
import { LocalTranslationRuntime } from './local-translation-runtime'
import { TranslationStore, TRANSLATION_SCHEMA } from './translation-store'

class MockChildProcess extends EventEmitter {
  killed = false
  exitCode: number | null = null
  readonly signals: string[] = []

  kill(signal: NodeJS.Signals | number = 'SIGTERM'): boolean {
    this.signals.push(String(signal))
    this.killed = true
    this.exitCode = 0
    queueMicrotask(() => this.emit('exit', 0))
    return true
  }
}

const tempRoots: string[] = []

async function createTempRoot(): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), 'tavro-local-trans-'))
  tempRoots.push(root)
  return root
}

async function createDummyExecutable(dir: string): Promise<string> {
  const bin = join(dir, 'mock-llama-server')
  await writeFile(bin, '#!/bin/sh\nexit 0\n', 'utf8')
  await chmod(bin, 0o755)
  return bin
}

function makeValidGgufBytes(totalBytes: number): Uint8Array {
  const buf = new Uint8Array(totalBytes)
  buf.set(Buffer.from('GGUF', 'ascii'), 0)
  return buf
}

afterEach(async () => {
  vi.useRealTimers()
  while (tempRoots.length > 0) {
    const dir = tempRoots.pop()!
    await rm(dir, { recursive: true, force: true })
  }
})

describe('LocalTranslationRuntime', () => {
  test('binds strictly to 127.0.0.1, deduplicates concurrent starts, and sleeps after idle timeout', async () => {
    vi.useFakeTimers()
    const spawnedArgs: (readonly string[])[] = []
    const children: MockChildProcess[] = []
    const states: string[] = []

    const runtime = new LocalTranslationRuntime({
      allocatePort: async () => 45678,
      spawnServer: (_bin, args) => {
        spawnedArgs.push(args)
        const child = new MockChildProcess()
        children.push(child)
        return child as unknown as ChildProcess
      },
      checkHealth: async () => true,
      onStateChange: (snap) => states.push(snap.runtimeState)
    })

    runtime.configureIdleSleep(true, 10)

    const [p1, p2] = await Promise.all([
      runtime.ensureReady({
        binaryPath: '/tmp/bin',
        modelPath: '/tmp/model.gguf',
        modelId: 'qwen2.5-3b'
      }),
      runtime.ensureReady({
        binaryPath: '/tmp/bin',
        modelPath: '/tmp/model.gguf',
        modelId: 'qwen2.5-3b'
      })
    ])

    expect(p1).toBe(45678)
    expect(p2).toBe(45678)
    expect(spawnedArgs).toHaveLength(1)
    expect(spawnedArgs[0]).toContain('127.0.0.1')
    expect(spawnedArgs[0]).not.toContain('0.0.0.0')
    expect(runtime.snapshot().runtimeState).toBe('running')

    // Active request prevents idle sleep.
    runtime.beginRequest()
    await vi.advanceTimersByTimeAsync(11 * 60_000)
    expect(runtime.snapshot().runtimeState).toBe('running')

    // Ending request starts 10-minute idle timer.
    runtime.endRequest()
    await vi.advanceTimersByTimeAsync(9 * 60_000)
    expect(runtime.snapshot().runtimeState).toBe('running')

    await vi.advanceTimersByTimeAsync(1 * 60_000 + 50)
    expect(runtime.snapshot().runtimeState).toBe('sleeping')
    expect(children[0].signals).toContain('SIGTERM')
    expect(states).toContain('sleeping')

    await runtime.shutdown()
    expect(runtime.snapshot().runtimeState).toBe('stopped')
  })
})

describe('LocalTranslationManager', () => {
  test('resumes partial download, falls back to mirror, verifies GGUF, starts runtime, and auto-enables', async () => {
    const root = await createTempRoot()
    const bin = await createDummyExecutable(root)
    const spec = LOCAL_TRANSLATION_MODEL_SPECS['qwen2.5-1.5b']
    const origMin = spec.minBytes
    spec.minBytes = 16

    try {
      const fullPayload = makeValidGgufBytes(64)
      const modelDest = localTranslationModelFilePath(root, 'qwen2.5-1.5b')
      await LocalTranslationManager.prototype.listInstalledModels.call({ dataRoot: root })
      // Seed partial file of 16 bytes to test Range resume.
      const { mkdir } = await import('node:fs/promises')
      await mkdir(join(root, 'models', 'translation'), { recursive: true })
      await writeFile(`${modelDest}.partial`, fullPayload.subarray(0, 16))

      let primaryCalls = 0
      let mirrorRangeHeader: string | null = null
      const installedEvents: string[] = []
      const statusUpdates: string[] = []

      const manager = new LocalTranslationManager({
        dataRoot: root,
        envServerPath: bin,
        fetcher: async (url, init) => {
          const href = String(url)
          if (href.includes('modelscope.cn')) {
            primaryCalls++
            return new Response(null, { status: 503 })
          }
          mirrorRangeHeader = new Headers(init?.headers).get('Range')
          const remaining = Buffer.from(fullPayload.subarray(16))
          return new Response(remaining, {
            status: 206,
            headers: {
              'Content-Range': `bytes 16-63/64`,
              'Content-Length': String(remaining.length)
            }
          })
        },
        runtimePorts: {
          allocatePort: async () => 49111,
          spawnServer: () => new MockChildProcess() as unknown as ChildProcess,
          checkHealth: async () => true
        },
        onStatusChange: (status) => statusUpdates.push(status.installState.status),
        onInstalled: async (modelId) => {
          installedEvents.push(modelId)
        }
      })

      await manager.install('qwen2.5-1.5b')

      expect(primaryCalls).toBe(1)
      expect(mirrorRangeHeader).toBe('bytes=16-')
      expect(installedEvents).toEqual(['qwen2.5-1.5b'])
      expect(statusUpdates).toContain('downloading')
      expect(statusUpdates).toContain('verifying')
      expect(statusUpdates).toContain('starting')

      const savedBytes = await readFile(modelDest)
      expect(savedBytes.byteLength).toBe(64)

      const status = await manager.status()
      expect(status.installedModels).toEqual(['qwen2.5-1.5b'])
      expect(status.runtimeState).toBe('running')
      expect(status.installState.status).toBe('idle')

      await manager.removeModel('qwen2.5-1.5b')
      const afterRemove = await manager.status()
      expect(afterRemove.installedModels).toEqual([])
      expect(afterRemove.runtimeState).toBe('stopped')
      await expect(stat(modelDest)).rejects.toThrow()
      await manager.shutdown()
    } finally {
      spec.minBytes = origMin
    }
  })

  test('cancelling install aborts cleanly and resets installState to idle', async () => {
    const root = await createTempRoot()
    const bin = await createDummyExecutable(root)

    const manager = new LocalTranslationManager({
      dataRoot: root,
      envServerPath: bin,
      fetcher: (_url, init) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => {
            reject(init.signal?.reason ?? new Error('aborted'))
          })
        })
    })

    const installing = manager.install('qwen2.5-3b')
    await new Promise((r) => setTimeout(r, 20))
    manager.cancelInstall()

    await expect(installing).rejects.toThrow()
    const status = await manager.status()
    expect(status.installState).toEqual({ status: 'idle' })
    await manager.shutdown()
  })

  test('corrupt model file fails verification, cleans partial file, and surfaces plain-language error', async () => {
    const root = await createTempRoot()
    const bin = await createDummyExecutable(root)
    const spec = LOCAL_TRANSLATION_MODEL_SPECS['qwen2.5-3b']
    const origMin = spec.minBytes
    spec.minBytes = 16

    try {
      const manager = new LocalTranslationManager({
        dataRoot: root,
        envServerPath: bin,
        fetcher: async () =>
          new Response(new Uint8Array(64), {
            status: 200,
            headers: { 'Content-Length': '64' }
          })
      })

      await expect(manager.install('qwen2.5-3b')).rejects.toThrow()
      const status = await manager.status()
      expect(status.installState.status).toBe('error')
      if (status.installState.status === 'error') {
        expect(status.installState.message).not.toMatch(/GGUF|llama|SHA/i)
      }
      await expect(
        stat(`${localTranslationModelFilePath(root, 'qwen2.5-3b')}.partial`)
      ).rejects.toThrow()
      await manager.shutdown()
    } finally {
      spec.minBytes = origMin
    }
  })
})

describe('Dual-mode store migration and service routing', () => {
  test('legacy API users default to api mode; switching modes preserves both configs independently', async () => {
    const fixture = await createToolDatabaseFixture(TRANSLATION_SCHEMA, 'chat-translation.sqlite')
    try {
      const store = new TranslationStore(fixture.db)
      // Fresh user defaults to 'local'.
      expect((await store.state()).mode).toBe('local')

      // Legacy user with saved source and no explicit mode defaults to 'api'.
      await store.setSource({
        kind: 'cc-switch',
        app: 'codex',
        id: 'legacy-provider',
        model: 'gpt-4o-mini'
      })
      expect((await store.state()).mode).toBe('api')

      // Switching to 'local' preserves source; switching back to 'api' preserves local settings.
      await store.setMode('local')
      await store.setLocalSettings({ modelId: 'qwen2.5-7b', idleSleepEnabled: false })
      let state = await store.state()
      expect(state.mode).toBe('local')
      expect(state.source).toEqual({
        kind: 'cc-switch',
        app: 'codex',
        id: 'legacy-provider',
        model: 'gpt-4o-mini'
      })
      expect(state.local).toEqual({
        modelId: 'qwen2.5-7b',
        idleSleepEnabled: false,
        idleSleepMinutes: 10
      })

      await store.setMode('api')
      state = await store.state()
      expect(state.mode).toBe('api')
      expect(state.local.modelId).toBe('qwen2.5-7b')
      expect(state.source?.id).toBe('legacy-provider')
    } finally {
      await fixture.close()
    }
  })

  test('ChatTranslationService routes local mode to 127.0.0.1 and caches without ephemeral port', async () => {
    const fixture = await createToolDatabaseFixture(TRANSLATION_SCHEMA, 'chat-translation.sqlite')
    try {
      const store = new TranslationStore(fixture.db)
      await store.setFlags({ outgoing: true, incoming: false })
      await store.setMode('local')

      let port = 50001
      let fetchCalls = 0
      let beginCalls = 0
      let endCalls = 0

      const service = new ChatTranslationService(store, {
        resolveCcSwitch: () => {
          throw new Error('Should not resolve CC Switch in local mode')
        },
        resolveLocal: () => ({
          key: 'local-translation',
          baseUrl: `http://127.0.0.1:${port++}/v1`,
          model: 'qwen2.5-3b',
          protocol: 'openai-compatible'
        }),
        beginLocalRequest: () => {
          beginCalls++
        },
        endLocalRequest: () => {
          endCalls++
        },
        fetch: async (url) => {
          fetchCalls++
          expect(String(url)).toMatch(/^http:\/\/127\.0\.0\.1:5000\d\/v1\/chat\/completions$/)
          const body = `data: ${JSON.stringify({ choices: [{ index: 0, delta: { content: 'Hello world.' }, finish_reason: 'stop' }] })}\n\ndata: [DONE]\n\n`
          return new Response(body, { headers: { 'Content-Type': 'text/event-stream' } })
        }
      })

      const first = await service.translate({
        id: 'req-1',
        text: '你好世界。',
        direction: 'outgoing',
        progress: () => {}
      })
      expect(first).toEqual({ state: 'translated', text: 'Hello world.' })
      expect(fetchCalls).toBe(1)
      expect(beginCalls).toBe(1)
      expect(endCalls).toBe(1)

      // Even if ephemeral port changes on next call, cache hits!
      const second = await service.translate({
        id: 'req-2',
        text: '你好世界。',
        direction: 'outgoing',
        progress: () => {}
      })
      expect(second).toEqual({ state: 'translated', text: 'Hello world.' })
      expect(fetchCalls).toBe(1)

      await service.shutdown()
    } finally {
      await fixture.close()
    }
  })
})
