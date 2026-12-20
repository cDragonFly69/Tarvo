import { EventEmitter, once } from 'node:events'
import { PassThrough } from 'node:stream'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { runRustWorkspaceTextSearch } from '../../../ripgrep/rust-workspace-text-search'

const { spawnCli, spawnRg } = vi.hoisted(() => ({ spawnCli: vi.fn(), spawnRg: vi.fn() }))
vi.mock('@tavro/process-host', () => ({ spawnProcess: spawnCli }))
vi.mock('../../../ripgrep/bundled-ripgrep-spawn', () => ({ spawnResolvedRipgrep: spawnRg }))

const row = JSON.stringify({
  type: 'match',
  data: {
    path: { text: './a.txt' },
    lines: { text: 'hit' },
    line_number: 1,
    submatches: [{ start: 0, end: 3 }]
  }
})
const empty = { status: 'ok' as const, files: [], totalMatches: 0, truncated: false }
const hit = {
  ...empty,
  files: [
    {
      filePath: '/repo/a.txt',
      relativePath: 'a.txt',
      matches: [{ line: 1, column: 1, matchLength: 3, lineContent: 'hit' }]
    }
  ],
  totalMatches: 1
}

type SearchReply = typeof hit | { status: 'error'; kind: 'invalid_request'; message: string }

// Inspect bytes sent by the real command client. Both peers are inert; Rust tests parse the wire.
function fixture() {
  const cli = Object.assign(new EventEmitter(), {
    stdin: new PassThrough(),
    stdout: new PassThrough(),
    stderr: new PassThrough(),
    kill: vi.fn()
  })
  const rg = Object.assign(new EventEmitter(), {
    stdout: new PassThrough(),
    stderr: new PassThrough(),
    kill: vi.fn(() => true)
  })
  const chunks: Buffer[] = []
  cli.stdin.on('data', (chunk: Buffer) => chunks.push(chunk))
  const sent = once(cli.stdin, 'end')
  const end = vi.spyOn(cli.stdin, 'end')
  spawnCli.mockReturnValue(cli)
  spawnRg.mockReturnValue(rg)
  const controller = new AbortController()
  const request = runRustWorkspaceTextSearch({
    executable: 'fixture-cli',
    rgProgram: 'fixture-rg',
    hostManaged: true,
    options: { rootPath: '/repo', query: 'hit' },
    rootPath: '/repo',
    resultRootPath: '/repo',
    signal: controller.signal,
    timeoutMs: 100,
    onSpawn: () => () => undefined
  })
  const settled = Promise.allSettled([request]).then(([outcome]) => outcome)
  async function reply(response: SearchReply) {
    const drained = once(cli.stdout, 'end')
    cli.stdout.end(JSON.stringify(response))
    cli.stderr.end()
    await drained
    cli.emit('close', 0, null)
  }
  async function endOutput() {
    const ended = once(rg.stdout, 'end')
    rg.stdout.resume()
    rg.stdout.end()
    await ended
  }
  async function expectWire(body: string) {
    expect(end).toHaveBeenCalledTimes(1)
    await sent
    const wire = Buffer.concat(chunks).toString()
    const split = wire.indexOf('\n')
    expect(JSON.parse(wire.slice(0, split))).toMatchObject({ source: { kind: 'stdin_framed' } })
    expect(wire.slice(split + 1)).toBe(body)
  }
  return { rg, end, endOutput, expectWire, reply, controller, settled }
}

describe('5.2 host-managed text tail framing', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
  })
  afterEach(() => {
    vi.restoreAllMocks()
    vi.useRealTimers()
  })

  it.each([
    { mode: 'clean', code: 0, commit: true },
    { mode: 'close first', code: 1, commit: true },
    { mode: 'failure', code: 2, commit: false },
    { mode: 'complete prefix', code: 2, commit: false },
    { mode: 'signal', code: null, commit: false },
    { mode: 'timeout', code: 0, commit: false }
  ])('frames exactly once: $mode', async ({ mode, code, commit }) => {
    const { rg, end, endOutput, expectWire, reply, settled } = fixture()
    const prefix = mode === 'complete prefix'
    const bytes = prefix ? `${row}\n${row}` : row
    const received = once(rg.stdout, 'data')
    rg.stdout.write(bytes)
    await received

    if (mode === 'close first') {
      rg.emit('close', code, null)
      expect(end).not.toHaveBeenCalled()
      await endOutput()
    } else if (mode === 'signal' || mode === 'timeout') {
      if (mode === 'timeout') {
        vi.advanceTimersByTime(100)
        expect(rg.kill).toHaveBeenCalledTimes(1)
      }
      rg.emit('close', code, mode === 'signal' ? 'SIGTERM' : null)
      expect(end).toHaveBeenCalledTimes(1)
      await endOutput() // A late end must not commit the tail or close twice.
    } else {
      await endOutput()
      expect(end).not.toHaveBeenCalled()
      rg.emit('close', code, null)
    }
    await expectWire(commit ? `${bytes}\n` : bytes)
    await reply(commit || prefix ? hit : empty)
    if (mode === 'failure' || mode === 'signal') {
      const label = mode === 'signal' ? 'SIGTERM' : '2'
      expect(await settled).toMatchObject({
        status: 'rejected',
        reason: { message: `Search failed (${label})` }
      })
    } else {
      expect(await settled).toMatchObject({
        status: 'fulfilled',
        value: { totalMatches: mode === 'timeout' ? 0 : 1, truncated: !commit }
      })
    }
  })

  it('does not commit late output after the parser reaches the cap', async () => {
    const { rg, end, reply, settled } = fixture()
    await reply({ ...hit, truncated: true })
    expect(rg.kill).toHaveBeenCalledTimes(1)
    rg.emit('close', null, 'SIGTERM')
    expect(await settled).toMatchObject({ status: 'fulfilled', value: { truncated: true } })
    expect(end).not.toHaveBeenCalled()
  })

  it('does not finish a cancelled input after a late end or close', async () => {
    const { rg, end, endOutput, controller, settled } = fixture()
    controller.abort()
    await endOutput()
    rg.emit('close', 0, null)
    expect(await settled).toMatchObject({ status: 'rejected', reason: { name: 'AbortError' } })
    expect(end).not.toHaveBeenCalled()
  })

  it('surfaces an old CLI rejecting the new tag without fallback', async () => {
    const { rg, endOutput, expectWire, reply, settled } = fixture()
    await endOutput()
    rg.emit('close', 0, null)
    await expectWire('\n')
    await reply({ status: 'error', kind: 'invalid_request', message: 'unknown source variant' })
    expect(await settled).toMatchObject({
      status: 'rejected',
      reason: { message: 'unknown source variant' }
    })
  })
})
