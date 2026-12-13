import { createReadStream } from 'node:fs'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import type { NativeChatMessage } from '../../../shared/native-chat/native-chat-types'
import { readNativeChatTranscript } from '../transcript-reader'
import { decodeTranscriptStream } from '../transcript-streaming/transcript-stream-lines'
import { streamAntigravityTranscriptViaRust } from './rust-antigravity-history'
import { streamGrokTranscriptViaRust } from './rust-grok-history'
import { streamOmpTranscriptViaRust } from './rust-omp-history'
import { decodeAntigravityTranscriptLine } from './transcript-line-decoders-antigravity'
import { decodeGrokTranscriptLine } from './transcript-line-decoders-grok'
import { decodeOmpTranscriptLine } from './transcript-line-decoders-omp'

const dirs: string[] = []

afterEach(async () => {
  await Promise.all(dirs.splice(0).map((d) => rm(d, { recursive: true, force: true })))
})

describe('rust 4.2b remaining providers real-binary equivalence', () => {
  it('matches TS decodeOmpTranscriptLine 100% through readNativeChatTranscript via real tavro-rust binary', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'tavro-rust-omp-history-'))
    dirs.push(dir)
    const filePath = join(dir, 'omp.jsonl')
    const tinyPngB64 =
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII='
    const hugePngB64 = 'iVBORw0KGgoAAAANSUhEUgAAnEAAAAABCAQAAAC1HAwCAAAA'

    const content = `${[
      JSON.stringify({ type: 'compaction', id: 'c1', timestamp: '2026-12-13T01:00:00.000Z' }),
      JSON.stringify({
        type: 'custom_message',
        id: 'adv1',
        customType: 'advisor',
        display: true,
        content: '<advisory>hidden</advisory>',
        details: {
          notes: [
            { advisor: 'Reviewer', severity: 'concern', note: 'check callers' },
            { note: 'plain note' }
          ]
        }
      }),
      JSON.stringify({
        type: 'custom_message',
        id: 'hidden1',
        display: false,
        content: 'should stay hidden'
      }),
      JSON.stringify({
        type: 'message',
        id: 'u1',
        timestamp: 1765587600,
        message: {
          role: 'user',
          content: [
            { type: 'text', text: '  inspect screenshot  ' },
            { type: 'image', mimeType: 'image/png', data: tinyPngB64 },
            { type: 'image', mimeType: 'image/png', data: hugePngB64 },
            { type: 'image', mimeType: 'image/png', data: 'blob:http://localhost/x' }
          ]
        }
      }),
      JSON.stringify({
        type: 'message',
        id: 'a1',
        timestamp: '2026-12-13T01:00:02.000Z',
        message: {
          role: 'assistant',
          model: 'claude-sonnet-4',
          provider: 'anthropic',
          usage: { input: 100, cacheWrite: 20, cacheRead: 5, output: 40 },
          content: [
            { type: 'thinking', thinking: 'plan first' },
            { type: 'toolCall', name: 'read', arguments: { path: 'a.rs' } }
          ]
        }
      }),
      JSON.stringify({
        type: 'message',
        id: 'tr1',
        message: { role: 'toolResult', isError: true, content: [{ text: 'boom' }] }
      }),
      JSON.stringify({
        type: 'message',
        id: 'bash1',
        message: { role: 'bashExecution', command: '  echo hi  ', output: 'hi\n', cancelled: true }
      }),
      JSON.stringify({
        type: 'message',
        id: 'py1',
        message: { role: 'pythonExecution', code: 'print(1)', output: '1\n', exitCode: 2 }
      }),
      JSON.stringify({
        type: 'message',
        id: 'fm1',
        message: { role: 'fileMention', files: [{ path: 'src/main.rs' }, { path: 'README.md' }] }
      }),
      JSON.stringify({
        type: 'message',
        id: 'aborted1',
        message: {
          role: 'assistant',
          stopReason: 'aborted',
          usage: { input: 50, output: 1 },
          content: []
        }
      }),
      JSON.stringify({
        type: 'message',
        message: { role: 'user', content: 'fallback id check' }
      })
    ].join('\n')}\n`
    await writeFile(filePath, content, 'utf8')

    const tsBaseline = await decodeTranscriptStream(
      createReadStream(filePath, { encoding: 'utf-8' }),
      filePath,
      0,
      decodeOmpTranscriptLine,
      true,
      Infinity,
      true
    )
    const rustResult = await readNativeChatTranscript('omp', 'ses-omp', {
      filePath,
      sourceOrder: true
    })

    expect('messages' in rustResult).toBe(true)
    if ('messages' in rustResult) {
      expect(rustResult.messages).toEqual(tsBaseline.messages)
    }
  })

  it('matches TS decodeGrokTranscriptLine 100% through readNativeChatTranscript via real tavro-rust binary', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'tavro-rust-grok-history-'))
    dirs.push(dir)
    const filePath = join(dir, 'grok.jsonl')

    const content = `${[
      JSON.stringify({
        type: 'user',
        id: 'boot',
        content: '<user_info>mac</user_info>\n<git_status>clean</git_status>\n<rules>brief</rules>'
      }),
      JSON.stringify({
        type: 'user',
        id: 'syn',
        synthetic_reason: 'reminder',
        content: 'ignored synthetic'
      }),
      JSON.stringify({
        type: 'user',
        id: 'u1',
        timestamp: '2026-12-13T02:00:00.000Z',
        content: '<user_query>/tmp/tavro-paste-123-abc.png check this bug</user_query>'
      }),
      JSON.stringify({
        type: 'user',
        id: 'u2',
        content: '<user_query>C:\\Users\\me\\tavro-paste-99.jpg</user_query>'
      }),
      JSON.stringify({
        type: 'reasoning',
        id: 'r1',
        summary: [{ text: 'step 1' }, { summary_text: 'step 2' }]
      }),
      JSON.stringify({
        type: 'assistant',
        id: 'a1',
        content: 'Running tool',
        tool_calls: [
          { name: 'bash', arguments: '{"cmd":"ls"}' },
          { tool: 'raw', arguments: 'not-json' }
        ]
      }),
      JSON.stringify({
        type: 'backend_tool_call',
        id: 'bt1',
        kind: { tool_type: 'web_search', q: 'rust' }
      }),
      JSON.stringify({
        type: 'tool_result',
        id: 'tr1',
        output: 'ok',
        is_error: true
      })
    ].join('\n')}\n`
    await writeFile(filePath, content, 'utf8')

    const tsBaseline = await decodeTranscriptStream(
      createReadStream(filePath, { encoding: 'utf-8' }),
      filePath,
      0,
      decodeGrokTranscriptLine,
      true,
      Infinity,
      true
    )
    const rustResult = await readNativeChatTranscript('grok', 'ses-grok', {
      filePath,
      sourceOrder: true
    })

    expect('messages' in rustResult).toBe(true)
    if ('messages' in rustResult) {
      expect(rustResult.messages).toEqual(tsBaseline.messages)
    }
  })

  it('matches TS decodeAntigravityTranscriptLine 100% via real tavro-rust binary', async () => {
    const rawLines = [
      JSON.stringify({
        step_index: 0,
        source: 'USER_EXPLICIT',
        type: 'USER_INPUT',
        created_at: '2026-12-13T03:00:00.000Z',
        content: 'prefix\n<USER_REQUEST>\n  build crate  \n</USER_REQUEST>\nsuffix'
      }),
      JSON.stringify({
        step_index: '1',
        source: 'MODEL',
        type: 'PLANNER_RESPONSE',
        model: 'gemini-2.5-pro',
        created_at: '2026-12-13T03:00:01.500Z',
        content: 'Built successfully.'
      }),
      JSON.stringify({
        step_index: 2,
        source: 'TOOL',
        type: 'TOOL_RESULT',
        content: 'ignored'
      }),
      JSON.stringify({
        step_index: -3,
        source: 'USER',
        type: 'REQUEST',
        content: 'bad index'
      }),
      JSON.stringify({
        step_index: '4',
        source: 'USER',
        type: 'REQUEST',
        content: 'plain prompt'
      })
    ]

    const tsSteps = rawLines
      .map((line) => decodeAntigravityTranscriptLine(line))
      .filter((step): step is { recordId: string; message: NativeChatMessage } => step !== null)

    const rustSteps: { recordId: string; message: NativeChatMessage }[] = []
    async function* chunks(): AsyncGenerator<Buffer> {
      yield Buffer.from(`${rawLines.join('\n')}\n`, 'utf8')
    }
    await streamAntigravityTranscriptViaRust({ emitLine: false }, chunks(), (event) => {
      if (event.recordId && event.message) {
        rustSteps.push({ recordId: event.recordId, message: event.message })
      }
    })

    expect(rustSteps).toEqual(tsSteps)
  })

  it('aborts and reaps Rust processes cleanly when cancelled mid-stream', async () => {
    const ompController = new AbortController()
    async function* ompChunks(): AsyncGenerator<Buffer> {
      yield Buffer.from('{"type":"message","id":"u1","message":{"role":"user","content":"hi"}}\n')
      ompController.abort()
      yield Buffer.from(
        '{"type":"message","id":"a1","message":{"role":"assistant","content":"ok"}}\n'
      )
    }
    await expect(
      streamOmpTranscriptViaRust(
        { filePath: '/tmp/abort-omp.jsonl' },
        ompChunks(),
        () => {},
        ompController.signal
      )
    ).rejects.toThrow()

    const grokController = new AbortController()
    async function* grokChunks(): AsyncGenerator<Buffer> {
      yield Buffer.from('{"type":"user","id":"u1","content":"hi"}\n')
      grokController.abort()
      yield Buffer.from('{"type":"assistant","id":"a1","content":"ok"}\n')
    }
    await expect(
      streamGrokTranscriptViaRust(
        { filePath: '/tmp/abort-grok.jsonl' },
        grokChunks(),
        () => {},
        grokController.signal
      )
    ).rejects.toThrow()

    const agyController = new AbortController()
    async function* agyChunks(): AsyncGenerator<Buffer> {
      yield Buffer.from('{"step_index":0,"source":"USER","type":"REQUEST","content":"hi"}\n')
      agyController.abort()
      yield Buffer.from(
        '{"step_index":1,"source":"MODEL","type":"PLANNER_RESPONSE","content":"ok"}\n'
      )
    }
    await expect(
      streamAntigravityTranscriptViaRust({}, agyChunks(), () => {}, agyController.signal)
    ).rejects.toThrow()
  })
})
