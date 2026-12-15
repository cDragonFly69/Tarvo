import { spawnProcess } from '@tavro/process-host'
import { existsSync, readFileSync } from 'node:fs'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createRustFileAuthClient } from '../ipc/filesystem/access/rust-file-auth-client'
import { createRustFileIoClient } from '../ipc/filesystem/reads/rust-file-io-client'
import {
  createRustWorkspaceCatalogClient,
  disposeRustWorkspaceCatalogWorker
} from '../workspaces/catalog/rust-workspace-catalog-client'
import { createRustToolsPolicyClient } from '../plugins/artifacts/rust-tools-policy-client'
import { rawUsageBatchFrames } from '../usage/rollups/rust-usage-frames'
import {
  disposeRustMultiplexClient,
  getRustMultiplexClient,
  RustMultiplexClient
} from './rust-multiplex-client'
import { rustRuntimeBinaryName } from './rust-runtime-path'

const rustBinary = join(
  process.cwd(),
  'native/tavro-rust/.build',
  `${process.platform}-${process.arch}`,
  rustRuntimeBinaryName()
)
const hasBinary = existsSync(rustBinary)
const posixHost = process.platform !== 'win32'

function waitForPidGone(pid: number, timeoutMs = 2_000): Promise<boolean> {
  const deadline = Date.now() + timeoutMs
  return new Promise((resolve) => {
    const check = (): void => {
      try {
        process.kill(pid, 0)
      } catch {
        resolve(true)
        return
      }
      if (Date.now() >= deadline) {
        resolve(false)
        return
      }
      setTimeout(check, 25)
    }
    check()
  })
}

async function waitForPendingZero(client: RustMultiplexClient, timeoutMs = 3_000): Promise<void> {
  const deadline = Date.now() + timeoutMs
  while (client.pendingRequestCount > 0) {
    if (Date.now() >= deadline) {
      throw new Error('timed out waiting for multiplex requests to drain')
    }
    await new Promise((resolve) => setTimeout(resolve, 5))
  }
}

afterEach(() => {
  disposeRustMultiplexClient()
  vi.unstubAllEnvs()
})

describe('resident multiplex hardening', () => {
  it.runIf(hasBinary && posixHost)(
    'keeps other shared service clients usable after one client or module disposes',
    async () => {
      vi.stubEnv('TAVRO_RUST_RUNTIME_PATH', rustBinary)
      const auth = createRustFileAuthClient()
      const io = createRustFileIoClient()
      const catalog = createRustWorkspaceCatalogClient()
      const tools = createRustToolsPolicyClient()
      const tempDir = await mkdtemp(join(tmpdir(), 'tavro-mux-dispose-'))
      let pid: number | null = null
      try {
        const file = join(tempDir, 'sample.txt')
        await writeFile(file, 'hello')
        expect(await auth.isDescendantOrEqual(file, tempDir)).toBe(true)
        pid = getRustMultiplexClient().pid
        expect(typeof pid).toBe('number')

        catalog.dispose()
        disposeRustWorkspaceCatalogWorker()
        expect(getRustMultiplexClient().pid).toBe(pid)
        expect((await io.stat(file)).size).toBe(5)
        expect(await tools.matchRelayToolPath('missing-tool')).toBeNull()
        expect(await auth.isDescendantOrEqual(file, tempDir)).toBe(true)
        expect(await createRustWorkspaceCatalogClient().probeWorktreePaths([tempDir])).toEqual({
          [tempDir]: 'directory'
        })
      } finally {
        auth.dispose()
        io.dispose()
        catalog.dispose()
        tools.dispose()
        disposeRustMultiplexClient()
        if (typeof pid === 'number') {
          expect(await waitForPidGone(pid)).toBe(true)
        }
        await rm(tempDir, { recursive: true, force: true })
      }
    }
  )

  it.runIf(hasBinary && posixHost)(
    'rebuilds the shared process for existing clients after global dispose',
    async () => {
      vi.stubEnv('TAVRO_RUST_RUNTIME_PATH', rustBinary)
      const auth = createRustFileAuthClient()
      const io = createRustFileIoClient()
      const tools = createRustToolsPolicyClient()
      const tempDir = await mkdtemp(join(tmpdir(), 'tavro-mux-rebuild-'))
      let secondPid: number | null = null
      try {
        const file = join(tempDir, 'sample.txt')
        await writeFile(file, 'hello')
        expect(await auth.isDescendantOrEqual(file, tempDir)).toBe(true)
        const firstPid = getRustMultiplexClient().pid
        expect(typeof firstPid).toBe('number')

        disposeRustMultiplexClient()
        expect(await waitForPidGone(firstPid!)).toBe(true)

        expect(await auth.isDescendantOrEqual(file, tempDir)).toBe(true)
        secondPid = getRustMultiplexClient().pid
        expect(typeof secondPid).toBe('number')
        expect(secondPid).not.toBe(firstPid)
        expect((await io.stat(file)).size).toBe(5)
        expect(await tools.matchRelayToolPath('missing-tool')).toBeNull()
      } finally {
        auth.dispose()
        io.dispose()
        tools.dispose()
        disposeRustMultiplexClient()
        if (typeof secondPid === 'number') {
          await waitForPidGone(secondPid)
        }
        await rm(tempDir, { recursive: true, force: true })
      }
    }
  )

  it.runIf(hasBinary)(
    'reclaims Rust sessions when in-flight open and openBatch requests are aborted',
    async () => {
      const fixture: {
        initial: { sessionId: string; cwd: string | null; currentModel: string | null }
        steps: { line: string }[]
      } = JSON.parse(
        readFileSync(
          join(
            process.cwd(),
            'native/tavro-rust/crates/tavro-usage/tests/fixtures/muse-records.json'
          ),
          'utf8'
        )
      )
      const step = fixture.steps[0]
      if (!step) {
        throw new Error('Muse records fixture has no steps.')
      }
      const batchFrames = rawUsageBatchFrames(
        'muse',
        [Buffer.from(step.line)],
        fixture.initial,
        false
      )
      const batchData = Buffer.concat(
        batchFrames.map((frame) => (typeof frame === 'string' ? Buffer.from(frame, 'utf8') : frame))
      ).toString('base64')
      const common = {
        projection: 'retained',
        nowMs: Date.parse('2026-12-07T00:00:00.000Z'),
        locale: 'en-US'
      }
      const client = new RustMultiplexClient({ executable: rustBinary })
      try {
        for (let index = 0; index < 140; index++) {
          const controller = new AbortController()
          const opener =
            index % 2 === 0
              ? client.request(
                  'usage',
                  'open',
                  { ...common, provider: 'muse', rawRecords: false },
                  { signal: controller.signal }
                )
              : client.request(
                  'usage',
                  'openBatch',
                  { ...common, provider: 'muse', rawRecords: true, data: batchData },
                  { signal: controller.signal }
                )
          controller.abort(new Error('cancel-opener'))
          await expect(opener).rejects.toThrow('cancel-opener')
          await client.request('system', 'ping', { delayMs: 0 })
        }
        await waitForPendingZero(client)
        const opened = await client.request<{ session: string }>('usage', 'open', {
          ...common,
          provider: 'muse',
          rawRecords: false
        })
        expect(typeof opened.session).toBe('string')
        await client.request('usage', 'close', { session: opened.session })
      } finally {
        await client.disposeGracefully()
      }
    }
  )

  it.runIf(hasBinary)('passes custom maxLineBytes to serve-multiplex', async () => {
    const spawnedArgs: string[][] = []
    const client = new RustMultiplexClient({
      executable: rustBinary,
      maxLineBytes: 512,
      spawn: (spec, selection) => {
        spawnedArgs.push([...spec.args])
        return spawnProcess(spec, selection)
      }
    })
    try {
      const response = await client.request<{ pong: boolean }>('system', 'ping', {
        delayMs: 0
      })
      expect(response.pong).toBe(true)
      expect(spawnedArgs).toEqual([['serve-multiplex', '--max-line-bytes', '512']])
    } finally {
      await client.disposeGracefully()
    }
  })
})
