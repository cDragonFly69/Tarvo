import { mkdtempSync, rmSync } from 'node:fs'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { RustProcessHostClient } from './rust-process-host-client'
import { rustRuntimeBinaryName } from './rust-runtime-path'

const execFileAsync = promisify(execFile)
const ORIGINAL_RUST_PATH = process.env.TAVRO_RUST_RUNTIME_PATH

function resolvedBinary(): string {
  return (
    process.env.TAVRO_RUST_RUNTIME_PATH ??
    resolve(
      process.cwd(),
      'native/tavro-rust/.build',
      `${process.platform}-${process.arch}`,
      rustRuntimeBinaryName()
    )
  )
}

beforeAll(() => {
  if (!process.env.TAVRO_RUST_RUNTIME_PATH) {
    process.env.TAVRO_RUST_RUNTIME_PATH = resolvedBinary()
  }
})

afterAll(() => {
  if (ORIGINAL_RUST_PATH === undefined) {
    delete process.env.TAVRO_RUST_RUNTIME_PATH
  } else {
    process.env.TAVRO_RUST_RUNTIME_PATH = ORIGINAL_RUST_PATH
  }
})

describe('tavro-runtime domain 6.5 process-host real binary E2E', () => {
  it('declares all domain 6.1-6.5 capabilities in tavro-rust capabilities output', async () => {
    const { stdout } = await execFileAsync(resolvedBinary(), ['capabilities'])
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: capabilities prints JSON with implemented string[].
    const parsed = JSON.parse(stdout) as { implemented: string[] }
    expect(parsed.implemented).toEqual(
      expect.arrayContaining([
        'runtime.controlled-process',
        'runtime.process-tree-probe',
        'runtime.pty-scrollback',
        'runtime.producer-pause',
        'runtime.daemon-lifecycle',
        'runtime.admission',
        'runtime.process-host'
      ])
    )
  })

  it('fails explicitly when tavro-rust binary is missing without silent fallback', async () => {
    const client = new RustProcessHostClient({
      executable: join(tmpdir(), `missing-tavro-rust-${process.pid}-${Date.now()}`)
    })
    try {
      await expect(client.probeSystemPtyLimit(500)).rejects.toThrow()
    } finally {
      client.dispose()
    }
  })

  it.skipIf(process.platform === 'win32')(
    'captures PTY process table, terminal ps, system PTY limit, and lsof probes on POSIX',
    async () => {
      const client = new RustProcessHostClient({ executable: resolvedBinary() })
      const tempDir = mkdtempSync(join(tmpdir(), 'tavro-domain65-'))
      try {
        const table = await client.capturePtyProcessTable(process.pid, 2_000)
        expect(table.rawOutput.length).toBeGreaterThan(0)
        expect(table.rows.some((row) => row.pid === process.pid)).toBe(true)

        const psOut = await client.readTerminalPs(
          ['-p', String(process.pid), '-o', 'pid=,ppid='],
          2_000
        )
        expect(psOut).not.toBeNull()
        expect(psOut).toContain(String(process.pid))

        const ptyLimit = await client.probeSystemPtyLimit(2_000)
        expect(ptyLimit).not.toBeNull()
        expect(ptyLimit!).toBeGreaterThan(0)

        const lsofDir = await client.probeLsofDirectory(tempDir, 5_000)
        expect(lsofDir.unavailable).toBe(false)
        expect(lsofDir.unused).toBe(true)
        expect(lsofDir.pids).toEqual([])

        const sockPath = join(tempDir, 'live.sock')
        const server = createServer()
        await new Promise<void>((resolveListen, rejectListen) => {
          server.once('error', rejectListen)
          server.listen(sockPath, () => resolveListen())
        })
        try {
          const lsofSock = await client.probeLsofUnixSocket(sockPath, 5_000)
          expect(lsofSock.status).toBe('lsof')
          expect(lsofSock.pids).toContain(process.pid)
        } finally {
          await new Promise<void>((resolveClose) => server.close(() => resolveClose()))
        }

        await expect(client.terminateWindowsProcessTree(process.pid, 1_000)).rejects.toThrow(
          /unavailable/i
        )
      } finally {
        client.dispose()
        rmSync(tempDir, { recursive: true, force: true })
      }
    }
  )
})
