import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { readNativeChatTranscript } from '../transcript-reader'
import { streamClaudeTranscriptViaRust } from './rust-claude-history'

const dirs: string[] = []

afterEach(async () => {
  await Promise.all(dirs.splice(0).map((d) => rm(d, { recursive: true, force: true })))
})

describe('rust-claude-history real subprocess integration', () => {
  it('reads and decodes Claude transcript through readNativeChatTranscript via real tavro-rust binary', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'tavro-rust-claude-history-'))
    dirs.push(dir)
    const filePath = join(dir, 'session.jsonl')
    await writeFile(
      filePath,
      `${[
        JSON.stringify({
          type: 'user',
          uuid: 'u1',
          timestamp: '2026-12-12T10:00:00.000Z',
          message: { role: 'user', content: '<bash-input>git status</bash-input>' }
        }),
        JSON.stringify({
          type: 'assistant',
          uuid: 'a1',
          timestamp: '2026-12-12T10:00:01.000Z',
          message: {
            role: 'assistant',
            content: [{ type: 'text', text: 'clean tree' }]
          }
        }),
        JSON.stringify({
          type: 'user',
          uuid: 'tn1',
          origin: { kind: 'task-notification' },
          timestamp: '2026-12-12T10:00:02.000Z',
          message: { role: 'user', content: 'background finished' }
        })
      ].join('\n')}\n`
    )

    const result = await readNativeChatTranscript('claude', 'ses-claude', { filePath })
    expect('messages' in result).toBe(true)
    if ('messages' in result) {
      expect(result.messages).toMatchObject([
        { id: 'u1', role: 'user', blocks: [{ type: 'text', text: '!git status' }] },
        { id: 'a1', role: 'assistant', blocks: [{ type: 'text', text: 'clean tree' }] },
        {
          id: 'tn1',
          role: 'system',
          blocks: [
            { type: 'text', text: '<task-notification>', presentation: 'provider-turn-start' }
          ]
        }
      ])
    }
  })

  it('aborts and reaps the Rust process when cancelled mid-stream', async () => {
    const controller = new AbortController()
    async function* slowChunks(): AsyncGenerator<Buffer> {
      yield Buffer.from('{"type":"user","uuid":"u1","message":{"role":"user","content":"hello"}}\n')
      controller.abort()
      yield Buffer.from(
        '{"type":"assistant","uuid":"a1","message":{"role":"assistant","content":"hi"}}\n'
      )
    }

    await expect(
      streamClaudeTranscriptViaRust(
        { mode: 'chat', filePath: '/tmp/abort.jsonl' },
        slowChunks(),
        () => {},
        controller.signal
      )
    ).rejects.toThrow()
  })
})
