import { expect, it } from 'vitest'
import { agentJournalItemKey } from '../../../../shared/agent-session/journal/agent-session-journal-item-key'
import type { AgentJournalStatusItem } from '../../../../shared/agent-session/journal/agent-session-journal-types'
import { CODEX_JOURNAL_ADMITTED } from './codex-structured-journal-contracts'
import { createCodexJournalTranslator } from './codex-structured-journal-translation'
import { CodexTurnFailures } from './codex-turn-failures'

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

it('keeps official-client refusals distinct from quota and strips local routes and trailing SSE', () => {
  const rows: AgentJournalStatusItem[] = []
  const failures = new CodexTurnFailures({
    activeTurn: () => null,
    append: (_threadId, _payload, frame) => {
      rows.push(frame.body)
      return CODEX_JOURNAL_ADMITTED
    }
  })
  const message =
    'unexpected status 403 Forbidden: Model API returned HTTP 403: {"error":{"message":"This account only allows Codex official clients"}}event: response.failed\ndata: {"error":"upstream_error"}, url: http://127.0.0.1:1234/bridge/private-route/v1/responses'
  const error = { message, codexErrorInfo: { httpConnectionFailed: { httpStatusCode: 403 } } }
  const payload = { turnId: 'turn', threadId: 'thread', error, willRetry: false }
  failures.appendTerminal('notification:error', payload, payload, 'thread')
  failures.appendCompletion(
    { threadId: 'thread', turn: { id: 'turn', status: 'failed', error } },
    'thread',
    () => {}
  )
  expect(rows).toHaveLength(1)
  expect(rows[0]?.failure).toMatchObject({
    kind: 'providerResponseFailed',
    detail: { text: 'This account only allows Codex official clients' }
  })
  expect(JSON.stringify(rows)).not.toMatch(/private-route|response.failed|upstream_error/)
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
