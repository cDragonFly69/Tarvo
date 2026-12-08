import { expect, test } from 'vitest'
import {
  agentSessionSendBodyFingerprint,
  agentSessionSendFields,
  structuredAgentSessionSendBody
} from '../../../shared/agent-session/requests/structured-agent-session-send-mutation'
import SyncDatabase from '../../sqlite/sync-database'
import { ChatTranslationService } from './chat-translation-service'
import { TranslationStore } from './translation-store'

const original = '请检查 `git status`、[文件](./README.md) 和 [Image](tavro-image:fixture-1)。'
const translated = 'Check `git status`, [文件](./README.md) and [Image](tavro-image:fixture-1).'
const protectedTranslation = 'Check ⟦DV_KEEP_0⟧, ⟦DV_KEEP_1⟧ and ⟦DV_KEEP_2⟧.'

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
  const db = new SyncDatabase(':memory:')
  try {
    const store = new TranslationStore(db)
    store.setFlags({ outgoing: true, incoming: false })
    store.setSource({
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
        expect(body.messages[0].content).toContain('⟦DV_KEEP_2⟧')
        if (calls === 1) {
          return response([event(protectedTranslation, 'stop')])
        }
        if (calls === 2) {
          return response([event('Check ⟦DV_KEEP_0⟧.', 'stop'), 'data: [DONE]\n\n'])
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
    await expect(service.translate(request)).rejects.toThrow('保留标记')
    await expect(service.translate(request)).resolves.toEqual({
      state: 'translated',
      text: translated
    })
    await expect(service.translate(request)).resolves.toEqual({
      state: 'translated',
      text: translated
    })
    expect(calls).toBe(3)
    expect(progress.every((text) => !text.includes('⟦'))).toBe(true)
  } finally {
    db.close()
  }
})

test('translation original is part of the send receipt but does not change provider echo identity', () => {
  const plain = structuredAgentSessionSendBody(translated, [])
  const sent = structuredAgentSessionSendBody(translated, [], [], original)
  expect(agentSessionSendFields({ body: sent }).body.translationOriginal).toBe(original)
  expect(sent.blocks).toEqual(plain.blocks)
  expect(agentSessionSendBodyFingerprint('session', sent)).toBe(
    agentSessionSendBodyFingerprint('session', plain)
  )
})
