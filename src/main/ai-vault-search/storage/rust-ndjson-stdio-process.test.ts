import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { PipedProcessSpawner } from '@tavro/process-host/process-spec'
import { RustNdjsonStdioProcess } from './rust-ndjson-stdio-process'

const children: ChildProcessWithoutNullStreams[] = []

const RESPOND_SCRIPT = [
  "const { createInterface } = require('node:readline')",
  'const rl = createInterface({ input: process.stdin })',
  "rl.on('line', (line) => {",
  '  const req = JSON.parse(line)',
  "  if (req.op === 'close') {",
  "    process.stdout.write(JSON.stringify({ id: req.id, ok: true }) + '\\n')",
  '    process.exit(0)',
  '  }',
  "  process.stdout.write(JSON.stringify({ id: req.id, ok: true, value: req.value ?? null }) + '\\n')",
  '})'
].join('\n')

const HANG_SCRIPT = 'process.stdin.resume()\nsetInterval(() => {}, 1000)'

const CRASH_SCRIPT = [
  'process.stdin.resume()',
  "process.stdin.once('data', () => process.exit(1))",
  'setInterval(() => {}, 1000)'
].join('\n')

const IGNORE_CLOSE_SCRIPT = [
  "const { createInterface } = require('node:readline')",
  'const rl = createInterface({ input: process.stdin })',
  "rl.on('line', (line) => {",
  '  const req = JSON.parse(line)',
  "  if (req.op === 'close') { return }",
  "  process.stdout.write(JSON.stringify({ id: req.id, ok: true, value: req.value ?? null }) + '\\n')",
  '})',
  'setInterval(() => {}, 1000)'
].join('\n')

function spawnNodeScript(script: string): ChildProcessWithoutNullStreams {
  const child = spawn(process.execPath, ['-e', script], {
    stdio: ['pipe', 'pipe', 'pipe']
  })
  children.push(child)
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: stdio is piped for all three descriptors.
  return child as ChildProcessWithoutNullStreams
}

function spawnerFor(scripts: ((launch: number) => string)[]): {
  spawnProcess: PipedProcessSpawner
  launches: () => number
} {
  let launches = 0
  return {
    launches: () => launches,
    spawnProcess: () => {
      const script = scripts[Math.min(launches, scripts.length - 1)]!(launches)
      launches += 1
      return spawnNodeScript(script)
    }
  }
}

function waitForExit(child: ChildProcessWithoutNullStreams): Promise<void> {
  if (child.exitCode !== null || child.signalCode !== null) {
    return Promise.resolve()
  }
  return new Promise((resolve) => child.once('close', () => resolve()))
}

afterEach(async () => {
  for (const child of children.splice(0)) {
    if (child.exitCode === null && child.signalCode === null) {
      child.kill('SIGKILL')
      await waitForExit(child)
    }
  }
})

describe('RustNdjsonStdioProcess recovery and bounded shutdown', () => {
  it('times out a hung request, kills the child and respawns a fresh process for the next request', async () => {
    const spawned = spawnerFor([() => HANG_SCRIPT, () => RESPOND_SCRIPT])
    const client = new RustNdjsonStdioProcess({
      label: 'test-ndjson',
      args: [],
      spawnProcess: spawned.spawnProcess,
      requestTimeoutMs: 1_500,
      closeTimeoutMs: 500
    })
    await expect(client.send({ value: 1 })).rejects.toThrow(/timed out after 1500ms/)
    expect(spawned.launches()).toBe(1)
    await vi.waitFor(() => expect(children[0]?.signalCode ?? children[0]?.exitCode).not.toBeNull())

    await expect(client.send({ value: 2 })).resolves.toMatchObject({ ok: true, value: 2 })
    expect(spawned.launches()).toBe(2)
    await client.close()
    expect(children[1]?.exitCode).toBe(0)
  })

  it('respawns after an unexpected child crash', async () => {
    const spawned = spawnerFor([() => CRASH_SCRIPT, () => RESPOND_SCRIPT])
    const client = new RustNdjsonStdioProcess({
      label: 'test-crash',
      args: [],
      spawnProcess: spawned.spawnProcess,
      requestTimeoutMs: 2_000,
      closeTimeoutMs: 500
    })
    await expect(client.send({ value: 1 })).rejects.toThrow(/exited/)
    expect(spawned.launches()).toBe(1)
    await expect(client.send({ value: 2 })).resolves.toMatchObject({ ok: true, value: 2 })
    expect(spawned.launches()).toBe(2)
    await client.close()
  })

  it('force-kills a child that ignores close beyond the bounded shutdown timeout', async () => {
    const spawned = spawnerFor([() => IGNORE_CLOSE_SCRIPT])
    const client = new RustNdjsonStdioProcess({
      label: 'test-close',
      args: [],
      spawnProcess: spawned.spawnProcess,
      requestTimeoutMs: 2_000,
      closeTimeoutMs: 500
    })
    await expect(client.send({ value: 1 })).resolves.toMatchObject({ ok: true, value: 1 })
    const startedAt = performance.now()
    await client.close({ timeoutMs: 120 })
    const elapsedMs = performance.now() - startedAt
    expect(elapsedMs).toBeLessThan(2_000)
    expect(children[0]?.signalCode ?? children[0]?.exitCode).not.toBeNull()
    await expect(client.send({ value: 2 })).rejects.toThrow(/closed/)
  })

  it('stays fail-closed after a permanent spawn error without retrying', async () => {
    let launches = 0
    const client = new RustNdjsonStdioProcess({
      label: 'test-missing',
      args: [],
      spawnProcess: () => {
        launches += 1
        throw Object.assign(new Error('spawn ENOENT'), { code: 'ENOENT' })
      }
    })
    await expect(client.send({})).rejects.toThrow(/spawn ENOENT/)
    await expect(client.send({})).rejects.toThrow(/spawn ENOENT/)
    expect(launches).toBe(1)
    await client.close()
  })
})
