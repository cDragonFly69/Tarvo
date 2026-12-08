import { mkdir, mkdtemp, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test, vi } from 'vitest'
import { parseMuseUsageFile, scanMuseUsageFiles } from './scanner'

function usage(inputTokens = 10, timestamp = 1796601600000000) {
  return {
    recorded_at: timestamp,
    payload_type: 'runtime.session',
    payload: {
      event: { kind: 'model_completed', usage: { input_tokens: inputTokens, output_tokens: 2 } }
    }
  }
}

test('streamed Muse records preserve occurrence identities, fork claims and partial tails', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'tavro-muse-stream-'))
  const path = join(directory, 'session.jsonl')
  const now = vi.spyOn(Date, 'now').mockReturnValue(Date.parse('2026-12-08T00:00:00Z'))
  try {
    const record = JSON.stringify(usage())
    await writeFile(path, `${`${record}\n`.repeat(2050)}{"model_completed":`)
    const stats = await stat(path)
    const input = {
      info: { path, mtimeMs: stats.mtimeMs, size: stats.size },
      sessionId: 'muse-session',
      inheritedCwd: directory,
      resolveWorktree: () => null
    }
    const claimed = new Set<string>()
    const claimEventKey = (key: string): boolean => {
      if (claimed.has(key)) {
        return false
      }
      claimed.add(key)
      return true
    }
    const first = await parseMuseUsageFile({ ...input, claimEventKey })
    expect(first.ownedEventKeys).toHaveLength(2050)
    expect(first.ownedEventKeys[0]).toBe('1796601600000000:10:0:2:0#0')
    expect(first.ownedEventKeys.at(-1)).toBe('1796601600000000:10:0:2:0#2049')
    expect(first.sessions).toHaveLength(1)
    expect(first.sessions[0]).toMatchObject({
      eventCount: 2050,
      totalInputTokens: 20500,
      totalTokens: 24600
    })
    expect(first.hasDeferredClaims).toBe(false)
    const duplicate = await parseMuseUsageFile({ ...input, claimEventKey })
    expect(duplicate.sessions).toEqual([])
    expect(duplicate.ownedEventKeys).toEqual([])
    expect(duplicate.hasDeferredClaims).toBe(true)
  } finally {
    now.mockRestore()
    await rm(directory, { recursive: true, force: true })
  }
})

test('retained children preserve context order and subagents inherit workspace changes', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'tavro-muse-tree-'))
  const parent = join(directory, '2026', '12', '07', 'session')
  const child = join(parent, 'subagent', 'child')
  const now = vi.spyOn(Date, 'now').mockReturnValue(Date.parse('2026-12-08T00:00:00Z'))
  const metadata = (workspace: string) => ({
    payload_type: 'runtime.session.metadata',
    payload: { record: { workspace_root: workspace, model_id: 'model-a' } }
  })
  try {
    await mkdir(child, { recursive: true })
    const retained = {
      children: [
        { record_json: metadata('/workspace/first') },
        { record_json: JSON.stringify(usage(10)) },
        {
          record_json: {
            payload_type: 'run.model.configured',
            payload: { record: { model_id: 'model-b' } }
          }
        },
        { record_json: usage(20) }
      ]
    }
    await writeFile(join(parent, 'session.jsonl'), `${JSON.stringify(retained)}\n`)
    await writeFile(join(child, 'session.jsonl'), `${JSON.stringify(usage(5))}\n`)
    const first = await scanMuseUsageFiles([], [], undefined, directory)
    expect(first.sessions).toHaveLength(1)
    expect(first.sessions[0]).toMatchObject({
      eventCount: 3,
      totalInputTokens: 35,
      totalTokens: 41
    })
    expect(first.processedFiles[0].sessions[0].usageEvents!.map((event) => event.model)).toEqual([
      'model-a',
      'model-b'
    ])
    expect(first.processedFiles[1].inheritedCwd).toBe('/workspace/first')
    expect(first.processedFiles[1].sessions[0].usageEvents![0].projectKey).toBe(
      'cwd:/workspace/first'
    )
    await writeFile(
      join(parent, 'session.jsonl'),
      `${JSON.stringify(metadata('/workspace/changed'))}\n`
    )
    const changed = await scanMuseUsageFiles([], first.processedFiles, undefined, directory)
    expect(changed.sessions[0]).toMatchObject({ eventCount: 1, totalTokens: 7 })
    expect(changed.processedFiles[1].inheritedCwd).toBe('/workspace/changed')
    expect(changed.processedFiles[1].sessions[0].usageEvents![0].projectKey).toBe(
      'cwd:/workspace/changed'
    )
  } finally {
    now.mockRestore()
    await rm(directory, { recursive: true, force: true })
  }
})

test('a deleted owner releases fork claims and a failed raw scan never returns partial success', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'tavro-muse-owner-'))
  const first = join(directory, '2026', '12', '07', 'a')
  const second = join(directory, '2026', '12', '07', 'b')
  try {
    await mkdir(first, { recursive: true })
    await mkdir(second)
    const body = `${JSON.stringify(usage())}\n`
    await writeFile(join(first, 'session.jsonl'), body)
    await writeFile(join(second, 'session.jsonl'), body)
    const original = await scanMuseUsageFiles([], [], undefined, directory)
    expect(original.sessions).toHaveLength(1)
    expect(original.sessions[0].sessionId).toBe('a')
    expect(original.processedFiles[1].hasDeferredClaims).toBe(true)
    await rm(first, { recursive: true })
    const reclaimed = await scanMuseUsageFiles([], original.processedFiles, undefined, directory)
    expect(reclaimed.sessions[0]).toMatchObject({ sessionId: 'b', eventCount: 1, totalTokens: 12 })
    await writeFile(
      join(second, 'session.jsonl'),
      `${body.repeat(2050)}${'x'.repeat(8 * 1024 * 1024 + 1)}`
    )
    await expect(
      scanMuseUsageFiles([], reclaimed.processedFiles, undefined, directory)
    ).rejects.toThrow('limit')
    await writeFile(join(second, 'session.jsonl'), body)
    const repaired = await scanMuseUsageFiles([], reclaimed.processedFiles, undefined, directory)
    expect(repaired.sessions[0]).toMatchObject({ sessionId: 'b', eventCount: 1, totalTokens: 12 })
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
})
