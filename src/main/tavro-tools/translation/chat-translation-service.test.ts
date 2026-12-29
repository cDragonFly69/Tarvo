import { expect, test } from 'vitest'
import {
  agentSessionSendBodyFingerprint,
  agentSessionSendFields,
  structuredAgentSessionSendBody
} from '../../../shared/agent-session/requests/structured-agent-session-send-mutation'
import { createToolDatabaseFixture } from '../tavro-tool-database.test-fixture'
import { ChatTranslationService } from './chat-translation-service'
import { TranslationStore, TRANSLATION_SCHEMA } from './translation-store'

const original = '请检查 `git status`、[文件](./README.md) 和 [Image](tavro-image:fixture-1)。'
const translated = 'Check `git status`, [文件](./README.md) and [Image](tavro-image:fixture-1).'
const protectedTranslation = 'Check [[KEEP_0]], [[KEEP_1]] and [[KEEP_2]].'

function event(text: string, finish: string | null): string {
  return `data: ${JSON.stringify({ choices: [{ index: 0, delta: { content: text }, finish_reason: finish }] })}\n\n`
}

function response(chunks: string[]): Response {
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      const bytes = new TextEncoder().encode(chunks.join(''))
      for (let start = 0; start < bytes.length; start += 3) {
        controller.enqueue(bytes.subarray(start, start + 3))
      }
      controller.close()
    }
  })
  return new Response(stream, { headers: { 'Content-Type': 'text/event-stream' } })
}

test('stream interruptions and changed placeholders cannot become a sendable or cached translation', async () => {
  const fixture = await createToolDatabaseFixture(TRANSLATION_SCHEMA, 'chat-translation.sqlite')
  const { db } = fixture
  try {
    const store = new TranslationStore(db)
    await store.setFlags({ outgoing: true, incoming: false })
    await store.setSource({
      kind: 'cc-switch',
      app: 'codex',
      id: 'isolated-fixture',
      model: 'translation-model'
    })
    const progress: string[] = []
    let calls = 0
    const service = new ChatTranslationService(store, {
      resolveCcSwitch: () => ({
        key: 'synthetic-test-credential',
        baseUrl: 'https://api.deepseek.com',
        protocol: 'deepseek',
        model: 'translation-model'
      }),
      fetch: async (url, init) => {
        calls++
        expect(url).toBe('https://api.deepseek.com/chat/completions')
        expect(init?.redirect).toBe('error')
        expect(new Headers(init?.headers).get('Authorization')).toBe(
          'Bearer synthetic-test-credential'
        )
        const body = JSON.parse(String(init?.body))
        expect(body.tool_choice).toBe('none')
        expect(body.messages[0].content).not.toContain('./README.md')
        expect(body.messages[0].content).toContain('[[KEEP_2]]')
        if (calls === 1) {
          return response([event(protectedTranslation, 'stop')])
        }
        if (calls === 2) {
          // First attempt drops placeholders -> triggers 1 silent retry
          return response([event('Check [[KEEP_0]].', 'stop'), 'data: [DONE]\n\n'])
        }
        if (calls === 3) {
          // Silent retry also drops placeholders -> fails cleanly without caching
          expect(body.messages[0].content).toContain('Correction:')
          expect(body.messages[0].content).toContain('[[KEEP_1]]')
          return response([event('Check [[KEEP_0]].', 'stop'), 'data: [DONE]\n\n'])
        }
        return response([
          event(protectedTranslation.slice(0, 14), null),
          event(protectedTranslation.slice(14), 'stop'),
          'data: [DONE]\n\n'
        ])
      }
    })
    const request = {
      id: 'same-submission',
      text: original,
      direction: 'outgoing' as const,
      progress: (text: string) => progress.push(text)
    }
    await expect(service.translate(request)).rejects.toThrow('提前结束')
    await expect(service.translate(request)).rejects.toThrow('未能完整保留原文中的代码或链接')
    await expect(service.translate(request)).resolves.toEqual({
      state: 'translated',
      text: translated
    })
    await expect(service.translate(request)).resolves.toEqual({
      state: 'translated',
      text: translated
    })
    expect(calls).toBe(4)
    expect(progress.every((text) => !text.includes('[[KEEP_') && !text.includes('⟦'))).toBe(true)
  } finally {
    await fixture.close()
  }
})

test('one manual reply preserves fenced code and links without enabling automatic translation', async () => {
  const fixture = await createToolDatabaseFixture(TRANSLATION_SCHEMA, 'chat-translation.sqlite')
  const store = new TranslationStore(fixture.db)
  const sentPrompts: string[] = []
  const service = new ChatTranslationService(store, {
    resolveCcSwitch: () => ({
      key: 'fixture',
      baseUrl: 'https://api.deepseek.com',
      protocol: 'deepseek',
      model: 'fixture'
    }),
    fetch: async (_url, init) => {
      const prompt = String(JSON.parse(String(init?.body)).messages[0].content)
      sentPrompts.push(prompt)
      if (sentPrompts.length === 1) {
        return response([event('## 检查 [[KEEP_0]]', 'stop'), 'data: [DONE]\n\n'])
      }
      return response([event('准备就绪。', 'stop'), 'data: [DONE]\n\n'])
    }
  })
  try {
    await store.setSource({ kind: 'cc-switch', app: 'codex', id: 'fixture', model: 'fixture' })
    const reply = {
      id: 'reply',
      direction: 'incoming' as const,
      text: '## Check [docs](./README.md)\n\n```js\nconst n = 1\n```\n\nReady.',
      progress: () => {}
    }
    await expect(service.translate({ ...reply, manual: true })).resolves.toEqual({
      state: 'translated',
      text: '## 检查 [docs](./README.md)\n\n```js\nconst n = 1\n```\n\n准备就绪。'
    })
    expect(sentPrompts).toHaveLength(2)
    expect(sentPrompts.every((prompt) => !prompt.includes('const n = 1'))).toBe(true)
    expect(await store.flags()).toEqual({ outgoing: false, incoming: false })
    await expect(service.translate(reply)).resolves.toEqual({ state: 'skipped' })
  } finally {
    await service.shutdown()
    await fixture.close()
  }
})

test('silent retry recovers when first attempt drops a placeholder', async () => {
  const fixture = await createToolDatabaseFixture(TRANSLATION_SCHEMA, 'chat-translation.sqlite')
  const store = new TranslationStore(fixture.db)
  const prompts: string[] = []
  const service = new ChatTranslationService(store, {
    resolveCcSwitch: () => ({
      key: 'fixture',
      baseUrl: 'https://api.deepseek.com',
      protocol: 'deepseek',
      model: 'fixture'
    }),
    fetch: async (_url, init) => {
      prompts.push(String(JSON.parse(String(init?.body)).messages[0].content))
      if (prompts.length === 1) {
        return response([event('Check [[KEEP_0]].', 'stop'), 'data: [DONE]\n\n'])
      }
      return response([event('Check 【keep 0】 and [KEEP_1].', 'stop'), 'data: [DONE]\n\n'])
    }
  })
  try {
    await store.setFlags({ outgoing: true, incoming: false })
    await store.setSource({ kind: 'cc-switch', app: 'codex', id: 'fixture', model: 'fixture' })
    const result = await service.translate({
      id: 'retry-recover',
      direction: 'outgoing',
      text: '请看 `pnpm test` 和 https://example.com/docs',
      progress: () => {}
    })
    expect(result).toEqual({
      state: 'translated',
      text: 'Check `pnpm test` and https://example.com/docs.'
    })
    expect(prompts).toHaveLength(2)
    expect(prompts[1]).toContain('missing [[KEEP_1]]')
  } finally {
    await service.shutdown()
    await fixture.close()
  }
})

test('translation original is part of the send receipt but does not change provider echo identity', async () => {
  const plain = structuredAgentSessionSendBody(translated, [])
  const sent = structuredAgentSessionSendBody(translated, [], [], original)
  expect(agentSessionSendFields({ body: sent }).body.translationOriginal).toBe(original)
  expect(sent.blocks).toEqual(plain.blocks)
  expect(agentSessionSendBodyFingerprint('session', sent)).toBe(
    agentSessionSendBodyFingerprint('session', plain)
  )
})

test('Kernex OpenAI compatible provider translates outgoing drafts and completed replies through one parser', async () => {
  const fixture = await createToolDatabaseFixture(TRANSLATION_SCHEMA, 'chat-translation.sqlite')
  const store = new TranslationStore(fixture.db)
  const sent: Headers[] = []
  const service = new ChatTranslationService(store, {
    resolveCcSwitch: () => ({
      key: 'sk-kernex-secret',
      baseUrl: 'https://kernex.example.test/v1',
      protocol: 'openai-compatible',
      model: 'deepseek-flash',
      customHeaders: { 'x-kernex-tenant': 'alpha' }
    }),
    fetch: async (_url, init) => {
      sent.push(new Headers(init?.headers))
      if (sent.length === 1) {
        const sse = [
          `data: ${JSON.stringify({ choices: [{ index: 0, delta: { reasoning_content: 'internal' }, finish_reason: null }] })}\n\n`,
          `data: ${JSON.stringify({ choices: [{ index: 0, delta: { content: 'Hello, world.' }, finish_reason: null }] })}\n\n`,
          `data: ${JSON.stringify({ choices: [{ index: 0, delta: {}, finish_reason: 'stop' }] })}\n\n`,
          'data: [DONE]\n\n'
        ].join('')
        const bytes = new TextEncoder().encode(sse)
        const stream = new ReadableStream<Uint8Array>({
          start(controller) {
            for (let start = 0; start < bytes.length; start += 5) {
              controller.enqueue(bytes.slice(start, start + 5))
            }
            controller.close()
          }
        })
        return new Response(stream, { headers: { 'Content-Type': 'text/event-stream' } })
      }
      return new Response(
        JSON.stringify({
          choices: [
            {
              index: 0,
              message: { role: 'assistant', content: '你好，再次见面。' },
              finish_reason: 'stop'
            }
          ]
        }),
        { headers: { 'Content-Type': 'application/json' } }
      )
    }
  })
  try {
    await store.setFlags({ outgoing: true, incoming: true })
    await store.setSource({
      kind: 'cc-switch',
      app: 'codex',
      id: 'kernex',
      model: 'deepseek-flash'
    })
    await expect(
      service.translate({
        id: 'outgoing-kernex',
        text: '你好，世界。',
        direction: 'outgoing',
        progress: () => {}
      })
    ).resolves.toEqual({ state: 'translated', text: 'Hello, world.' })
    await expect(
      service.translate({
        id: 'incoming-kernex',
        text: 'Hello again.',
        direction: 'incoming',
        progress: () => {}
      })
    ).resolves.toEqual({ state: 'translated', text: '你好，再次见面。' })
    expect(sent).toHaveLength(2)
    expect(
      sent.every(
        (headers) =>
          headers.get('x-kernex-tenant') === 'alpha' &&
          headers.get('authorization') === 'Bearer sk-kernex-secret'
      )
    ).toBe(true)
  } finally {
    await service.shutdown()
    await fixture.close()
  }
})

test('queued translation cancellation preserves earlier settings and shutdown drains active work', async () => {
  const fixture = await createToolDatabaseFixture(TRANSLATION_SCHEMA, 'chat-translation.sqlite')
  const store = new TranslationStore(fixture.db)
  const resolving = Promise.withResolvers<void>()
  const releaseSource = Promise.withResolvers<void>()
  const fetching = Promise.withResolvers<void>()
  const releaseFetch = Promise.withResolvers<void>()
  let signal: AbortSignal | null | undefined
  let resolutions = 0
  const service = new ChatTranslationService(store, {
    resolveCcSwitch: async () => {
      if (++resolutions === 1) {
        resolving.resolve()
        await releaseSource.promise
      }
      return {
        key: 'fixture',
        baseUrl: 'https://api.deepseek.com',
        protocol: 'deepseek',
        model: 'fixture'
      }
    },
    fetch: async (_url, init) => {
      signal = init?.signal
      fetching.resolve()
      await releaseFetch.promise
      signal?.throwIfAborted()
      throw new Error('Cancelled fetch must not finish successfully')
    }
  })
  try {
    await Promise.all([service.setFlag('outgoing', true), service.setFlag('incoming', true)])
    expect(await store.flags()).toEqual({ outgoing: true, incoming: true })
    const source = {
      kind: 'cc-switch' as const,
      app: 'codex' as const,
      id: 'fixture',
      model: 'fixture'
    }
    const selection = service.selectSource(source)
    await resolving.promise
    const request = {
      id: 'queued',
      text: original,
      direction: 'outgoing' as const,
      progress: () => {}
    }
    const cancelled = expect(service.translate(request)).rejects.toThrow('翻译已取消')
    service.cancel(request.id)
    releaseSource.resolve()
    await selection
    await cancelled
    expect((await store.state()).source).toEqual(source)
    expect(resolutions).toBe(1)
    const active = expect(service.translate({ ...request, id: 'active' })).rejects.toThrow(
      '正在关闭'
    )
    await fetching.promise
    const closing = service.shutdown()
    expect(signal?.aborted).toBe(true)
    await expect(service.setFlag('outgoing', false)).rejects.toThrow('正在关闭')
    await expect(service.selectSource(null)).rejects.toThrow('正在关闭')
    releaseFetch.resolve()
    await active
    await closing
  } finally {
    releaseSource.resolve()
    releaseFetch.resolve()
    await service.shutdown()
    await fixture.close()
  }
})

test('plain outgoing text and [Image #N] prefixed messages never send placeholder instructions or trigger false placeholder errors', async () => {
  const fixture = await createToolDatabaseFixture(TRANSLATION_SCHEMA, 'chat-translation.sqlite')
  const store = new TranslationStore(fixture.db)
  const sentPrompts: string[] = []
  const service = new ChatTranslationService(store, {
    resolveCcSwitch: () => ({
      key: 'fixture',
      baseUrl: 'https://api.deepseek.com',
      protocol: 'deepseek',
      model: 'fixture'
    }),
    fetch: async (_url, init) => {
      const prompt = String(JSON.parse(String(init?.body)).messages[0].content)
      sentPrompts.push(prompt)
      if (sentPrompts.length === 1) {
        return response([
          event('Now take a look at how the environment is doing.', 'stop'),
          'data: [DONE]\n\n'
        ])
      }
      return response([event("Can't you access and view this image?", 'stop'), 'data: [DONE]\n\n'])
    }
  })
  try {
    await store.setFlags({ outgoing: true, incoming: false })
    await store.setSource({ kind: 'cc-switch', app: 'codex', id: 'fixture', model: 'fixture' })

    await expect(
      service.translate({
        id: 'plain-outgoing',
        text: '现在你看看环境咋样',
        direction: 'outgoing',
        progress: () => {}
      })
    ).resolves.toEqual({
      state: 'translated',
      text: 'Now take a look at how the environment is doing.'
    })

    await expect(
      service.translate({
        id: 'image-prefixed-outgoing',
        text: '[Image #1] 这个图片你无法访问查看么？',
        direction: 'outgoing',
        progress: () => {}
      })
    ).resolves.toEqual({
      state: 'translated',
      text: "[Image #1] Can't you access and view this image?"
    })

    expect(sentPrompts).toHaveLength(2)
    expect(sentPrompts[0]).not.toContain('KEEP')
    expect(sentPrompts[1]).not.toContain('KEEP')
    expect(sentPrompts[1]).not.toContain('[Image #1]')
  } finally {
    await service.shutdown()
    await fixture.close()
  }
})
