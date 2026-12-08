import { spawnProcess } from '@tavro/process-host'
import type { PipedProcessSpawner } from '@tavro/process-host/process-spec'
import type { ChildProcessWithoutNullStreams } from 'node:child_process'
import { once } from 'node:events'
import { expect, test } from 'vitest'
import { aggregateUsageEventsWithRust, createRustUsageAccumulator } from './rust-usage-aggregation'

const EVENT = {
  sessionId: 'session',
  timestamp: '2026-12-07T00:00:00Z',
  day: '2026-12-07',
  model: null,
  projectKey: 'project',
  projectLabel: 'Project',
  repoId: null,
  worktreeId: null,
  inputTokens: 1,
  cachedInputTokens: 0,
  outputTokens: 0,
  reasoningOutputTokens: 0,
  totalTokens: 1
}
const LARGE_EVENT = { ...EVENT, projectLabel: 'x'.repeat(2 * 1024 * 1024) }

function controlledProcess(script: string): {
  spawn: PipedProcessSpawner
  started: Promise<ChildProcessWithoutNullStreams>
} {
  let started!: (child: ChildProcessWithoutNullStreams) => void
  const ready = new Promise<ChildProcessWithoutNullStreams>((resolve) => {
    started = resolve
  })
  return {
    started: ready,
    spawn: () => {
      const child = spawnProcess({
        program: process.execPath,
        args: ['-e', script],
        stdio: ['pipe', 'pipe', 'pipe', 'ipc']
      })
      started(child)
      return child
    }
  }
}

test('a blocked real pipe stops pulling input and resumes without losing bytes', async () => {
  const peer = controlledProcess(`
    let bytes = 0;
    process.on('message', () => {
      process.stdin.on('data', chunk => { bytes += chunk.length });
      process.stdin.on('end', () => {
        process.stdout.end(JSON.stringify({ sessions: [], dailyAggregates: [], bytes }));
        process.disconnect();
      });
    });
    process.send('ready');
  `)
  let produced = 0
  function* events() {
    for (let i = 0; i < 4; i++) {
      produced++
      yield LARGE_EVENT
    }
  }
  const result = aggregateUsageEventsWithRust('muse', events(), 'sessions', {
    spawnProcess: peer.spawn
  })
  const child = await peer.started
  try {
    await once(child, 'message')
    expect(produced).toBe(1)
    child.send('read')
    expect(await result).toEqual({
      sessions: [],
      dailyAggregates: [],
      bytes: 4 * Buffer.byteLength(`${JSON.stringify(LARGE_EVENT)}\n`)
    })
    expect(child.exitCode).toBe(0)
  } finally {
    if (child.exitCode === null && child.signalCode === null) {
      child.kill('SIGKILL')
    }
    await Promise.allSettled([result])
  }
})

test('abort after finalize rejects the result and waits for the child to close', async () => {
  const peer = controlledProcess(`
    process.on('message', () => {});
    process.stdin.resume();
    process.stdin.on('end', () => process.send('input-ended'));
  `)
  const accumulator = createRustUsageAccumulator('muse', 'sessions', { spawnProcess: peer.spawn })
  await accumulator.add(EVENT)
  const child = await peer.started
  const inputEnded = once(child, 'message')
  const result = accumulator.finalize()
  const rejected = expect(result).rejects.toThrow('aborted')
  try {
    await inputEnded
    await accumulator.abort()
    await rejected
    expect(child.exitCode !== null || child.signalCode !== null).toBe(true)
    await expect(accumulator.finalize()).rejects.toThrow('aborted')
  } finally {
    await accumulator.abort()
  }
})

test('aborting a pending raw Codex batch rejects its response and reaps the peer', async () => {
  const peer = controlledProcess(`
    process.on('message', () => {});
    process.stdin.once('data', () => process.send('batch-started'));
    process.stdin.resume();
  `)
  const accumulator = createRustUsageAccumulator('codex', 'retained', {
    rawRecords: true,
    spawnProcess: peer.spawn
  })
  const result = accumulator.parseRawBatch(
    [Buffer.from('{}')],
    {
      sessionId: 's',
      sessionCwd: null,
      currentCwd: null,
      currentModel: null,
      previousTotals: null
    },
    false
  )
  const rejected = expect(result).rejects.toThrow('aborted')
  const child = await peer.started
  try {
    await once(child, 'message')
    await accumulator.abort()
    await rejected
    expect(child.exitCode !== null || child.signalCode !== null).toBe(true)
    await expect(accumulator.finalize()).rejects.toThrow('aborted')
  } finally {
    await accumulator.abort()
  }
})

test('early successful exit cannot accept an incomplete input or hang a drain wait', async () => {
  const peer = controlledProcess(`process.stdout.end('{"sessions":[],"dailyAggregates":[]}');`)
  const accumulator = createRustUsageAccumulator('muse', 'sessions', { spawnProcess: peer.spawn })
  try {
    await expect(accumulator.add(LARGE_EVENT)).rejects.toBeInstanceOf(Error)
    await expect(accumulator.finalize()).rejects.toBeInstanceOf(Error)
  } finally {
    await accumulator.abort()
  }
})

test.each(['{', '{}', 'null'])(
  'invalid peer output %s fails instead of returning a projection',
  async (output) => {
    const peer = controlledProcess(`
    process.stdin.resume();
    process.stdin.on('end', () => { process.stdout.end(${JSON.stringify(output)}); process.disconnect() });
  `)
    await expect(
      aggregateUsageEventsWithRust('muse', [EVENT], 'sessions', {
        spawnProcess: peer.spawn
      })
    ).rejects.toBeInstanceOf(Error)
  }
)

test('an aborted empty stream and an oversized event cannot become successful empty results', async () => {
  const aborted = createRustUsageAccumulator('muse')
  await aborted.abort()
  await expect(aborted.finalize()).rejects.toThrow('aborted')
  const oversized = createRustUsageAccumulator('muse')
  await expect(
    oversized.add({ ...EVENT, projectLabel: 'x'.repeat(8 * 1024 * 1024) })
  ).rejects.toThrow('exceeds 8 MiB')
  await expect(oversized.finalize()).rejects.toThrow('exceeds 8 MiB')
})
