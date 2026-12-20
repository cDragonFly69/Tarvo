import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { prepareLegacyTranscriptImport } from '../../agent-session-journal/history-import/journal-legacy-import'
import { readProviderLocalHistory } from './rust-provider-history'

const tempDirs: string[] = []

function makeTempDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix))
  tempDirs.push(dir)
  return dir
}

afterEach(() => {
  for (const dir of tempDirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true })
  }
})

describe('rust-provider-history (Claude, OMP, Grok, Antigravity)', () => {
  it('imports Claude transcripts with noise filtering, meta-user handling, duplicate-key UUIDs, and source validation', async () => {
    const dir = makeTempDir('tavro-rust-claude-history-')
    const file = join(dir, 'claude-session-1.jsonl')
    const lines = [
      JSON.stringify({ type: 'progress', sessionId: 'claude-session-1', cwd: dir, data: 'noise' }),
      JSON.stringify({
        type: 'user',
        isMeta: true,
        sessionId: 'claude-session-1',
        uuid: 'u-meta-only',
        message: { role: 'user', content: 'hidden caveat' }
      }),
      '{"type":"user","uuid":"u-old","uuid":"u-real","sessionId":"orig-sess","cwd":"/other","message":{"role":"user","content":"hello claude"}}',
      JSON.stringify({
        type: 'assistant',
        uuid: 'u-reply',
        sessionId: 'orig-sess',
        message: { role: 'assistant', content: [{ type: 'text', text: 'hi back' }] }
      })
    ]
    writeFileSync(file, `${lines.join('\n')}\n`, 'utf8')

    const prepared = await prepareLegacyTranscriptImport({
      agent: 'claude',
      sessionId: 'claude-session-1',
      options: {
        filePath: file,
        source: { providerSessionId: 'orig-sess', workspaceCwd: dir }
      }
    })
    expect(prepared.ok).toBe(true)
    if (!prepared.ok) {
      return
    }
    expect(prepared.sourceEmpty).toBe(false)
    expect(prepared.items).toHaveLength(2)
    expect(prepared.items[0].identity).toEqual({
      provider: 'claude',
      sessionId: 'orig-sess',
      uuid: 'u-real'
    })
    expect(prepared.items[1].identity).toEqual({
      provider: 'claude',
      sessionId: 'orig-sess',
      uuid: 'u-reply'
    })

    // Metadata-only Claude file reports sourceEmpty = true and skips identity validation.
    const metaOnly = join(dir, 'meta-only.jsonl')
    writeFileSync(
      metaOnly,
      `${JSON.stringify({ type: 'progress', sessionId: 'other', cwd: '/wrong' })}\n`,
      'utf8'
    )
    const emptyPrepared = await prepareLegacyTranscriptImport({
      agent: 'claude',
      sessionId: 'claude-session-1',
      options: {
        filePath: metaOnly,
        source: { providerSessionId: 'claude-session-1', workspaceCwd: dir }
      }
    })
    expect(emptyPrepared.ok).toBe(true)
    if (emptyPrepared.ok) {
      expect(emptyPrepared.sourceEmpty).toBe(true)
      expect(emptyPrepared.items).toHaveLength(0)
    }
  })

  it('imports OMP transcripts with session metadata, noise filtering, and settled forkTipItemIds', async () => {
    const dir = makeTempDir('tavro-rust-omp-history-')
    const file = join(dir, 'omp-session-1.jsonl')
    const lines = [
      JSON.stringify({ type: 'session', id: 'omp-1', cwd: dir }),
      JSON.stringify({ type: 'thinking_level_change', level: 'high' }),
      JSON.stringify({ type: 'custom_message', id: 'c-hidden', display: false, content: 'skip' }),
      JSON.stringify({ type: 'message', id: 'm1', message: { role: 'user', content: 'question' } }),
      JSON.stringify({
        type: 'message',
        id: 'm2',
        message: { role: 'assistant', stopReason: 'stop', content: [{ type: 'text', text: 'ans' }] }
      })
    ]
    writeFileSync(file, `${lines.join('\n')}\n`, 'utf8')

    const prepared = await prepareLegacyTranscriptImport({
      agent: 'omp',
      sessionId: 'omp-1',
      options: {
        filePath: file,
        source: { providerSessionId: 'omp-1', workspaceCwd: dir }
      }
    })
    expect(prepared.ok).toBe(true)
    if (!prepared.ok) {
      return
    }
    expect(prepared.items).toHaveLength(2)
    expect(prepared.forkTipItemIds).toEqual(['legacy:omp:omp-1:m1', 'legacy:omp:omp-1:m2'])
  })

  it('imports Grok and Antigravity transcripts and preserves physical byte offsets across invalid UTF-8', async () => {
    const dir = makeTempDir('tavro-rust-grok-agy-')
    const grokFile = join(dir, 'transcript.jsonl')
    const l1 = Buffer.from(
      `${JSON.stringify({ type: 'user', id: 'skip', synthetic_reason: 'bootstrap', content: 'boot' })}\n`
    )
    const l2Prefix = Buffer.from('{"type":"user","id":"g1","content":"bad ')
    const badBytes = Buffer.from([0xff, 0xfe])
    const l2Suffix = Buffer.from('"}\n')
    const l3 = Buffer.from(`${JSON.stringify({ type: 'assistant', content: 'ok' })}\n`)
    writeFileSync(grokFile, Buffer.concat([l1, l2Prefix, badBytes, l2Suffix, l3]))

    const offsets: number[] = []
    const summary = await readProviderLocalHistory({
      provider: 'grok',
      filePath: grokFile,
      visit: (event) => {
        offsets.push(event.offset)
      }
    })
    expect(offsets).toEqual([
      l1.length,
      l1.length + l2Prefix.length + badBytes.length + l2Suffix.length
    ])
    expect(summary.consumedBytes).toBe(
      l1.length + l2Prefix.length + badBytes.length + l2Suffix.length + l3.length
    )

    const agyNested = mkdtempSync(join(tmpdir(), 'tavro-agy-'))
    tempDirs.push(agyNested)
    const convDir = join(agyNested, 'agy-conv-1', '.system_generated', 'logs')
    const { mkdirSync } = await import('node:fs')
    mkdirSync(convDir, { recursive: true })
    const convFile = join(convDir, 'transcript.jsonl')
    writeFileSync(
      convFile,
      `${[
        JSON.stringify({ step_index: 0, source: 'SYSTEM', type: 'CHECKPOINT', content: 'skip' }),
        JSON.stringify({
          step_index: 1,
          source: 'USER_EXPLICIT',
          type: 'USER_INPUT',
          content: 'hi'
        }),
        JSON.stringify({
          step_index: '2',
          source: 'MODEL',
          type: 'PLANNER_RESPONSE',
          content: 'yo'
        })
      ].join('\n')}\n`,
      'utf8'
    )
    const agyPrepared = await prepareLegacyTranscriptImport({
      agent: 'antigravity',
      sessionId: 'agy-conv-1',
      options: { filePath: convFile }
    })
    expect(agyPrepared.ok).toBe(true)
    if (agyPrepared.ok) {
      expect(agyPrepared.items).toHaveLength(2)
      expect(agyPrepared.items[0].identity).toEqual({
        provider: 'legacy',
        agent: 'antigravity',
        sessionId: 'agy-conv-1',
        recordId: 'step:1'
      })
      expect(agyPrepared.items[1].identity).toEqual({
        provider: 'legacy',
        agent: 'antigravity',
        sessionId: 'agy-conv-1',
        recordId: 'step:2'
      })
    }
  })

  it('rejects oversized records and reclaims child process on AbortSignal cancellation', async () => {
    const dir = makeTempDir('tavro-rust-provider-bounds-')
    const file = join(dir, 'big.jsonl')
    writeFileSync(file, `${JSON.stringify({ type: 'user', content: 'a'.repeat(512) })}\n`, 'utf8')

    await expect(
      readProviderLocalHistory({
        provider: 'grok',
        filePath: file,
        maxRecordBytes: 128,
        visit: () => {}
      })
    ).rejects.toThrow(/exceeds 128 byte limit/)

    const controller = new AbortController()
    controller.abort(new Error('cancelled-by-test'))
    await expect(
      readProviderLocalHistory({
        provider: 'claude',
        filePath: file,
        signal: controller.signal,
        visit: () => {}
      })
    ).rejects.toThrow(/cancelled-by-test/)
  })
})
