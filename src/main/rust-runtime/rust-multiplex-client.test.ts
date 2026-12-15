import { execFileSync, spawn, type ChildProcessByStdio } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { Readable, Writable } from 'node:stream'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createRustFileAuthClient } from '../ipc/filesystem/access/rust-file-auth-client'
import { createRustFileIoClient } from '../ipc/filesystem/reads/rust-file-io-client'
import { createRustWorkspaceCatalogClient } from '../workspaces/catalog/rust-workspace-catalog-client'
import { createRustToolsPolicyClient } from '../plugins/artifacts/rust-tools-policy-client'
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

function serveMultiplexChildren(parentPid: number): number[] {
  const output = execFileSync('/bin/ps', ['-ax', '-o', 'pid=,ppid=,command='], {
    encoding: 'utf8'
  })
  return output
    .split('\n')
    .map((line) => line.trim().match(/^(\d+)\s+(\d+)\s+(.+)$/))
    .filter((match): match is RegExpMatchArray => match !== null)
    .filter((match) => Number(match[2]) === parentPid && match[3].includes('serve-multiplex'))
    .map((match) => Number(match[1]))
}

type DirectServeProcess = {
  child: ChildProcessByStdio<Writable, Readable, Readable>
  responses: unknown[]
  waitFor: (count: number) => Promise<void>
  stderr: () => string
}

function spawnServeMultiplex(args: string[]): DirectServeProcess {
  const child = spawn(rustBinary, ['serve-multiplex', ...args], {
    stdio: ['pipe', 'pipe', 'pipe']
  })
  const responses: unknown[] = []
  let pending = ''
  let stderrText = ''
  const waiters: { count: number; timer: NodeJS.Timeout; resolve: () => void }[] = []
  child.stdout.setEncoding('utf8')
  child.stdout.on('data', (chunk: string) => {
    pending += chunk
    let newline = pending.indexOf('\n')
    while (newline !== -1) {
      const line = pending.slice(0, newline).trim()
      pending = pending.slice(newline + 1)
      if (line.length > 0) {
        responses.push(JSON.parse(line))
      }
      newline = pending.indexOf('\n')
    }
    for (const waiter of waiters.filter((entry) => responses.length >= entry.count)) {
      clearTimeout(waiter.timer)
      waiters.splice(waiters.indexOf(waiter), 1)
      waiter.resolve()
    }
  })
  child.stderr.setEncoding('utf8')
  child.stderr.on('data', (chunk: string) => {
    stderrText += chunk
  })
  return {
    child,
    responses,
    stderr: () => stderrText,
    waitFor: (count: number) =>
      responses.length >= count
        ? Promise.resolve()
        : new Promise<void>((resolve, reject) => {
            const waiter = {
              count,
              resolve,
              timer: setTimeout(() => {
                waiters.splice(waiters.indexOf(waiter), 1)
                reject(new Error(`timed out waiting for multiplex response: ${stderrText}`))
              }, 3_000)
            }
            waiters.push(waiter)
          })
  }
}

afterEach(() => {
  disposeRustMultiplexClient()
  vi.unstubAllEnvs()
})

describe('resident multiplex tavro-rust client', () => {
  it.runIf(hasBinary && posixHost)(
    'shares one resident multiplex process across file-io, auth, catalog and tools-policy clients',
    async () => {
      vi.stubEnv('TAVRO_RUST_RUNTIME_PATH', rustBinary)
      // Workers can reuse a process whose previous file's multiplex child is still exiting.
      const before = new Set(serveMultiplexChildren(process.pid))
      const auth = createRustFileAuthClient()
      const io = createRustFileIoClient()
      const catalog = createRustWorkspaceCatalogClient()
      const tools = createRustToolsPolicyClient()
      const tempDir = await mkdtemp(join(tmpdir(), 'tavro-mux-shared-'))
      try {
        const file = join(tempDir, 'sample.txt')
        await writeFile(file, 'hello')
        expect(await auth.isDescendantOrEqual(file, tempDir)).toBe(true)
        expect((await io.stat(file)).size).toBe(5)
        expect(await catalog.probeWorktreePaths([tempDir])).toEqual({ [tempDir]: 'directory' })
        expect(await tools.matchRelayToolPath('missing-tool-path')).toBeNull()
        const pid = getRustMultiplexClient().pid
        expect(typeof pid).toBe('number')
        expect(serveMultiplexChildren(process.pid).filter((child) => !before.has(child))).toEqual([
          pid
        ])
        disposeRustMultiplexClient()
        expect(await waitForPidGone(pid!)).toBe(true)
      } finally {
        auth.dispose()
        io.dispose()
        catalog.dispose()
        tools.dispose()
        disposeRustMultiplexClient()
        await rm(tempDir, { recursive: true, force: true })
      }
    }
  )

  it('fails explicitly when the tavro-rust binary is missing', async () => {
    const client = new RustMultiplexClient({
      executable: '/nonexistent/path/to/tavro-rust-multiplex'
    })
    try {
      await expect(
        client.callService('workspace-file-auth', {
          op: 'is_descendant_or_equal',
          targetPath: '/tmp/a',
          basePath: '/tmp'
        })
      ).rejects.toThrow()
      await expect(
        client.request('usage', 'open', {
          provider: 'muse',
          projection: 'retained',
          nowMs: 0,
          locale: 'en-US',
          rawRecords: true
        })
      ).rejects.toThrow()
    } finally {
      client.dispose()
    }
  })

  it.runIf(hasBinary)(
    'correlates concurrent ids, cancels timed out requests and honors abort signals',
    async () => {
      const client = new RustMultiplexClient({ executable: rustBinary })
      try {
        const [delayed, immediate, auth] = await Promise.all([
          client.request<{ pong: boolean }>('system', 'ping', { delayMs: 20 }),
          client.request<{ pong: boolean }>('system', 'ping', { delayMs: 0 }),
          client.callService<
            { op: string; targetPath: string; basePath: string },
            { ok?: boolean; result?: boolean }
          >('workspace-file-auth', {
            op: 'is_descendant_or_equal',
            targetPath: '/tmp/a/b',
            basePath: '/tmp/a'
          })
        ])
        expect(delayed.pong).toBe(true)
        expect(immediate.pong).toBe(true)
        expect(auth.result).toBe(true)
        const firstPid = client.pid
        await expect(
          client.request('system', 'ping', { delayMs: 200 }, { timeoutMs: 20 })
        ).rejects.toThrow(/timed out after 20 ms/)
        const recovered = await client.request<{ pong: boolean }>('system', 'ping', {
          delayMs: 0
        })
        expect(recovered.pong).toBe(true)
        expect(client.pid).not.toBe(firstPid)
        const abandonedPid = client.pid
        const controller = new AbortController()
        const aborted = client.request(
          'system',
          'ping',
          { delayMs: 120 },
          { signal: controller.signal }
        )
        controller.abort(new Error('caller cancelled'))
        await expect(aborted).rejects.toThrow('caller cancelled')
        const afterAbort = await client.request<{ pong: boolean }>('system', 'ping', {
          delayMs: 0
        })
        expect(afterAbort.pong).toBe(true)
        expect(client.pid).toBe(abandonedPid)
      } finally {
        await client.disposeGracefully()
      }
    }
  )

  it.runIf(hasBinary && posixHost)(
    'enforces bounded lines, keeps serving after framing errors and exits on stdin EOF',
    async () => {
      const proc = spawnServeMultiplex(['--max-line-bytes', '512'])
      try {
        proc.child.stdin.write(`${'x'.repeat(2048)}\n`)
        await proc.waitFor(1)
        expect(proc.responses[0]).toMatchObject({ id: null, ok: false })
        expect(proc.responses[0]).toHaveProperty(
          'error',
          expect.stringContaining('byte line limit')
        )
        proc.child.stdin.write('not-json\n')
        await proc.waitFor(2)
        expect(proc.responses[1]).toMatchObject({ id: null, ok: false })
        proc.child.stdin.write('{"id":7,"service":"system","op":"ping","params":{}}\n')
        await proc.waitFor(3)
        expect(proc.responses[2]).toEqual({ id: 7, ok: true, result: { pong: true } })
        const exited = new Promise<number | null>((resolve) => {
          proc.child.once('exit', (code) => resolve(code))
        })
        proc.child.stdin.end()
        expect(await exited).toBe(0)
      } finally {
        if (proc.child.exitCode === null) {
          proc.child.kill('SIGKILL')
        }
      }
    }
  )

  it.runIf(hasBinary && posixHost)(
    'exits cleanly with zero orphan processes on graceful dispose and parent exit',
    async () => {
      const client = new RustMultiplexClient({ executable: rustBinary })
      await client.request('system', 'ping', { delayMs: 0 })
      const pid = client.pid
      expect(typeof pid).toBe('number')
      await client.disposeGracefully()
      expect(await waitForPidGone(pid!)).toBe(true)

      const tempDir = mkdtempSync(join(tmpdir(), 'tavro-mux-parent-'))
      try {
        const pidFile = join(tempDir, 'child.pid')
        const script = [
          "const {spawn}=require('node:child_process')",
          "const {writeFileSync}=require('node:fs')",
          "const child=spawn(process.env.MUX_BIN,['serve-multiplex'],{stdio:['pipe','pipe','pipe']})",
          "child.stdout.once('data',()=>{writeFileSync(process.env.PID_FILE,String(child.pid));process.exit(0)})",
          "child.stdin.write(JSON.stringify({id:1,service:'system',op:'ping',params:{}})+'\\n')",
          'setTimeout(()=>process.exit(2),3000)'
        ].join(';')
        const helper = spawn(process.execPath, ['-e', script], {
          env: { ...process.env, MUX_BIN: rustBinary, PID_FILE: pidFile },
          stdio: 'ignore'
        })
        const code = await new Promise<number | null>((resolve) => {
          helper.once('exit', resolve)
        })
        expect(code).toBe(0)
        const childPid = Number(readFileSync(pidFile, 'utf8'))
        expect(childPid).toBeGreaterThan(0)
        expect(await waitForPidGone(childPid, 3_000)).toBe(true)
      } finally {
        rmSync(tempDir, { recursive: true, force: true })
      }
    }
  )
})
