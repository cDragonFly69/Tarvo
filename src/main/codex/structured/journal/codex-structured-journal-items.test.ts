import { expect, it } from 'vitest'
import { agentJournalItemKey } from '../../../../shared/agent-session/journal/agent-session-journal-item-key'
import type { AgentJournalStatusItem } from '../../../../shared/agent-session/journal/agent-session-journal-types'
import { CODEX_JOURNAL_ADMITTED } from './codex-structured-journal-contracts'
import { createCodexJournalTranslator } from './codex-structured-journal-translation'
import { CodexTurnFailures } from './codex-turn-failures'
import { structuredAgentSessionStatusBlock } from '../../../../shared/agent-session/view/structured-agent-session-status-block'
import { agentSessionFailureFact } from '../../../../shared/agent-session/failures/agent-session-failure'
import { agentSessionFailureWords } from '../../../../shared/agent-session/failures/agent-session-failure-words'

const restricted =
  'unexpected status 403 Forbidden: Model API returned HTTP 403: ' +
  '{"error":{"message":"This account only allows Codex official clients","type":"forbidden_error"}}' +
  'event: response.failed\ndata: {"type":"response.failed"}\n, url: http://127.0.0.1:1234/bridge/fixture/v1/responses'

it('keeps one actionable Codex client refusal without persisting the bridge URL or the trailing event', () => {
  const rows: AgentJournalStatusItem[] = []
  const failures = new CodexTurnFailures({
    activeTurn: () => 'turn',
    authentication: () => 'api',
    append: (_thread, _payload, frame) => {
      rows.push(frame.body)
      return CODEX_JOURNAL_ADMITTED
    }
  })
  const error = {
    message: restricted,
    codexErrorInfo: { httpConnectionFailed: { httpStatusCode: 403 } }
  }
  const payload = { threadId: 'thread', turnId: 'turn', error, willRetry: false }
  failures.appendTerminal('notification:error', payload, payload, 'thread')
  failures.appendCompletion({ turn: { id: 'turn', status: 'failed', error } }, 'thread', () => {})
  expect(rows).toHaveLength(1)
  expect(rows[0]?.failure).toMatchObject({
    kind: 'codexOfficialClientRequired',
    detail: { text: 'HTTP 403: This account only allows Codex official clients' }
  })
  expect(JSON.stringify(rows)).not.toMatch(/127\.0\.0\.1|response\.failed/)
})

it('recovers the restriction from an old Codex error row without changing other provider diagnostics', () => {
  const row = {
    kind: 'status' as const,
    tone: 'error' as const,
    ...agentSessionFailureWords(
      agentSessionFailureFact('providerResponseFailed', {
        detail: { text: restricted, audience: 'person' }
      }),
      { agentName: 'Codex', surface: 'row' }
    ),
    providerFrame: {
      provider: 'codex' as const,
      kind: 'notification:error',
      payload: {
        head: restricted,
        byteLength: restricted.length,
        truncated: false,
        digest: 'fixture'
      }
    }
  }
  const block = structuredAgentSessionStatusBlock(row)
  expect(block.failure?.kind).toBe('codexOfficialClientRequired')
  expect(JSON.stringify(block)).not.toMatch(/127\.0\.0\.1|response\.failed/)
  const other = { ...row, providerFrame: { ...row.providerFrame, provider: 'claude' as const } }
  expect(structuredAgentSessionStatusBlock(other).failure).toEqual(row.failure)
})

it('keeps a reply whose item id a provider reuses in a later turn as its own row', () => {
  const rows = new Map<string, unknown>()
  const translator = createCodexJournalTranslator({
    sink: {
      appendItem: (identity, body) => rows.set(agentJournalItemKey(identity), body),
      appendTombstone: () => {},
      publish: () => {}
    }
  })
  const send = (method: string, params: Record<string, unknown>): void => {
    translator.handle({ type: 'notification', sessionId: 's', threadId: 't', method, params })
  }
  for (const [turnId, text] of [
    ['turn-a', 'first answer'],
    ['turn-b', 'second answer']
  ]) {
    const item = { type: 'agentMessage', id: 'msg_0', text: '' }
    const user = { type: 'userMessage', id: `user-${turnId}`, content: [] }
    send('turn/started', { threadId: 't', turn: { id: turnId } })
    send('item/completed', { threadId: 't', turnId, item: user })
    send('item/started', { threadId: 't', turnId, item })
    send('item/agentMessage/delta', { threadId: 't', turnId, itemId: 'msg_0', delta: text })
    send('item/completed', { threadId: 't', turnId, item: { ...item, text } })
    send('turn/completed', { threadId: 't', turn: { id: turnId, status: 'completed' } })
  }
  translator.flush()

  const bodyJson = (key: string): string | undefined => JSON.stringify(rows.get(key))
  // Ordinal 1 follows the user echo, matching how history import numbers each turn.
  expect([...rows.keys()]).toEqual(['codex:t:turn-a:1', 'codex:t:turn-b:1'])
  expect(bodyJson('codex:t:turn-a:1')).toContain('first answer')
  expect(bodyJson('codex:t:turn-b:1')).toContain('second answer')
})

it('journals Codex throttles as provider unavailability and quota errors as usage limits', () => {
  const rows: AgentJournalStatusItem[] = []
  const failures = new CodexTurnFailures({
    activeTurn: () => null,
    append: (_threadId, _payload, frame) => {
      rows.push(frame.body)
      return CODEX_JOURNAL_ADMITTED
    }
  })
  failures.observe('notification:account/rateLimits/updated', {
    rateLimits: {
      limitId: 'codex',
      secondary: { usedPercent: 78, windowDurationMins: 10080, resetsAt: null }
    }
  })

  const errors = [
    {
      message: 'exceeded retry limit, last status: 429 Too Many Requests',
      codexErrorInfo: { responseTooManyFailedAttempts: { httpStatusCode: 429 } }
    },
    { message: 'Slow down', codexErrorInfo: 'rateLimitExceeded' },
    { message: 'You’ve hit your usage limit.', codexErrorInfo: 'usageLimitExceeded' }
  ]
  const threadId = 'thread'
  for (const [index, error] of errors.entries()) {
    const payload = {
      threadId,
      turnId: `turn-${index}`,
      willRetry: false,
      error: { ...error, additionalDetails: null }
    }
    failures.appendTerminal('notification:error', payload, payload, threadId)
  }

  expect(rows.map((row) => row.failure?.kind)).toEqual([
    'providerUnavailable',
    'providerUnavailable',
    'usageLimitReached'
  ])
})

it.each([
  [
    'unexpected status 401 Unauthorized: {"code":"INVALID_API_KEY","message":"Invalid API key"}',
    'providerResponseFailed'
  ],
  [
    'unexpected status 401 Unauthorized: [redacted] 该令牌额度已用尽 !token.UnlimitedQuota && token.RemainQuota = -1',
    'usageLimitReached'
  ]
] as const)('keeps an API failure classified after Codex retries: %s', (message, kind) => {
  const rows: AgentJournalStatusItem[] = []
  const translator = createCodexJournalTranslator({
    authentication: () => 'api',
    sink: {
      appendItem: (_identity, body) => {
        if (body.kind === 'status') {
          rows.push(body)
        }
      },
      appendTombstone: () => {},
      publish: () => {}
    }
  })
  const send = (willRetry: boolean, codexErrorInfo: unknown) =>
    translator.handle({
      type: 'notification',
      sessionId: 'session',
      threadId: 'thread',
      method: 'error',
      params: { threadId: 'thread', turnId: 'turn', willRetry, error: { message, codexErrorInfo } }
    })
  send(true, { responseStreamConnectionFailed: { httpStatusCode: 401 } })
  send(false, 'other')
  const failure = rows.find((row) => row.failure?.kind === kind)?.failure
  expect(failure).toMatchObject({ kind, detail: { text: message } })
  expect(rows.some((row) => row.failure?.kind === 'notSignedIn')).toBe(false)
  translator.dispose()
})
