import { describe, expect, test } from 'vitest'
import {
  classifyClaudeOAuthUsageErrorViaRust,
  classifyCodexRpcFailureKindViaRust,
  classifyHttpUsageErrorViaRust,
  classifyThrownUsageRequestErrorViaRust,
  evaluateStreamTerminalViaRust,
  feedStreamTerminalSessionViaRust,
  finishStreamTerminalSessionViaRust,
  openStreamTerminalSessionViaRust,
  sanitizeErrorSummaryViaRust
} from './rust-stream-errors-client'
import { classifyThrownUsageRequestError } from './providers/usage-request-failure-kind'
import { classifyClaudeOAuthUsageError } from './providers/claude/claude-usage-error-classification'
import {
  createClaudeUsageRequestError,
  OAuthUsageError
} from './providers/claude/claude-oauth-usage-error'
import { classifyCodexRpcErrorFailureKind } from './providers/codex/codex-rpc-failure-kind'
import { readModelStream } from '../cc-switch/protocol/model-stream-read'

describe('Domain 7.5 Rust stream terminal & error classification (real tavro-rust binary)', () => {
  test('evaluates SSE and JSONL terminal states (completed, truncated, tool_call_pending, empty, html_redirect)', async () => {
    const [completed, truncated, pendingTool, empty, htmlRedirect, jsonlTruncated] =
      await Promise.all([
        evaluateStreamTerminalViaRust({
          format: 'sse',
          protocol: 'chat-completions',
          contentType: 'text/event-stream',
          chunks: [
            'data: {"choices":[{"index":0,"delta":{"content":"hello"},"finish_reason":null}]}\n\n',
            'data: {"choices":[{"index":0,"delta":{},"finish_reason":"stop"}]}\n\n',
            'data: [DONE]\n\n'
          ],
          eof: true
        }),
        evaluateStreamTerminalViaRust({
          format: 'sse',
          protocol: 'chat-completions',
          contentType: 'text/event-stream',
          chunks: [
            'data: {"choices":[{"index":0,"delta":{"content":"partial"},"finish_reason":"stop"}]}\n\n'
          ],
          eof: true
        }),
        evaluateStreamTerminalViaRust({
          format: 'sse',
          protocol: 'anthropic',
          contentType: 'text/event-stream',
          chunks: [
            'data: {"type":"message_start","message":{}}\n\n',
            'data: {"type":"content_block_start","index":0,"content_block":{"type":"tool_use","id":"call_1","name":"shell"}}\n\n'
          ],
          eof: true
        }),
        evaluateStreamTerminalViaRust({
          format: 'sse',
          protocol: 'responses',
          contentType: 'text/event-stream',
          chunks: [],
          eof: true
        }),
        evaluateStreamTerminalViaRust({
          format: 'sse',
          protocol: 'chat-completions',
          contentType: 'text/event-stream',
          chunks: [
            '<!DOCTYPE html><html><head><title>Sign in</title></head><body>Login</body></html>'
          ],
          eof: true
        }),
        evaluateStreamTerminalViaRust({
          format: 'jsonl',
          protocol: 'generic',
          contentType: 'application/x-ndjson',
          chunks: ['{"type":"delta","text":"ok"}\n', '{"type":"delta","text":"cut'],
          eof: true
        })
      ])

    expect(completed).toMatchObject({
      status: 'completed',
      completed: true,
      finishReason: 'stop',
      sawDoneMarker: true
    })
    expect(truncated).toMatchObject({
      status: 'truncated',
      completed: false
    })
    expect(pendingTool).toMatchObject({
      status: 'tool_call_pending',
      completed: false,
      pendingToolCalls: 1
    })
    expect(empty).toMatchObject({
      status: 'empty',
      completed: false,
      sawData: false
    })
    expect(htmlRedirect).toMatchObject({
      status: 'html_redirect',
      completed: false,
      htmlRedirectDetected: true
    })
    expect(htmlRedirect.error?.failureKind).toBe('stale-token')
    expect(jsonlTruncated).toMatchObject({
      status: 'truncated',
      completed: false
    })
  })

  test('supports incremental open/feed/finish stream terminal sessions and enforces size bounds', async () => {
    const opened = await openStreamTerminalSessionViaRust({
      format: 'sse',
      protocol: 'anthropic',
      contentType: 'text/event-stream',
      maxBytes: 1024
    })
    expect(opened.state.status).toBe('in_progress')

    const mid = await feedStreamTerminalSessionViaRust(
      opened.sessionId,
      'data: {"type":"message_start","message":{}}\n\ndata: {"type":"content_block_start","index":0,"content_block":{"type":"text","text":""}}\n\n'
    )
    expect(mid.status).toBe('in_progress')
    expect(mid.openBlocks).toBe(1)

    const done = await feedStreamTerminalSessionViaRust(
      opened.sessionId,
      'data: {"type":"content_block_stop","index":0}\n\ndata: {"type":"message_delta","delta":{"stop_reason":"end_turn"}}\n\ndata: {"type":"message_stop"}\n\n'
    )
    expect(done.status).toBe('completed')
    const finalized = await finishStreamTerminalSessionViaRust(opened.sessionId)
    expect(finalized).toMatchObject({
      status: 'completed',
      completed: true,
      finishReason: 'stop',
      openBlocks: 0
    })

    const oversized = await evaluateStreamTerminalViaRust({
      format: 'sse',
      protocol: 'generic',
      chunks: ['x'.repeat(200)],
      eof: true,
      maxBytes: 64
    })
    expect(oversized.status).toBe('error')
    expect(oversized.error?.code).toBe('stream_size_exceeded')
  })

  test('classifies usage request, Claude OAuth, Codex RPC, and HTTP/quota errors identically to host contracts', async () => {
    expect(await classifyThrownUsageRequestError(new SyntaxError('Unexpected token <'))).toBe(
      'parse'
    )
    expect(await classifyThrownUsageRequestError(new TypeError('fetch failed'))).toBe('network')

    const timeout = await classifyThrownUsageRequestErrorViaRust(
      Object.assign(new TypeError('fetch failed'), {
        cause: Object.assign(new Error('connect ETIMEDOUT'), { code: 'ETIMEDOUT' })
      })
    )
    expect(timeout).toMatchObject({ failureKind: 'network', category: 'timeout', retryable: true })

    expect(
      await classifyClaudeOAuthUsageError(new OAuthUsageError('Rate limited', 429, true))
    ).toEqual({
      failureKind: 'rate-limited',
      shouldAttemptCliFallback: false,
      shouldAttemptDelegatedRefresh: false,
      terminal: true
    })
    expect(
      await classifyClaudeOAuthUsageError(new OAuthUsageError('Unauthorized', 401, true))
    ).toEqual({
      failureKind: 'stale-token',
      shouldAttemptCliFallback: true,
      shouldAttemptDelegatedRefresh: true,
      terminal: false
    })
    expect(
      await classifyClaudeOAuthUsageError(
        new OAuthUsageError('Missing user:profile scope', 403, true)
      )
    ).toEqual({
      failureKind: 'missing-scope',
      shouldAttemptCliFallback: false,
      shouldAttemptDelegatedRefresh: false,
      terminal: true
    })
    expect(
      await classifyClaudeOAuthUsageError(new OAuthUsageError('Forbidden', 403, true))
    ).toEqual({
      failureKind: 'stale-token',
      shouldAttemptCliFallback: true,
      shouldAttemptDelegatedRefresh: true,
      terminal: false
    })
    expect(
      await classifyClaudeOAuthUsageError(new OAuthUsageError('Bad Gateway', 502, false))
    ).toEqual({
      failureKind: 'server',
      shouldAttemptCliFallback: true,
      shouldAttemptDelegatedRefresh: false,
      terminal: false
    })

    const reqErr = await createClaudeUsageRequestError(new SyntaxError('bad json'))
    expect(await classifyClaudeOAuthUsageError(reqErr)).toEqual({
      failureKind: 'parse',
      shouldAttemptCliFallback: true,
      shouldAttemptDelegatedRefresh: false,
      terminal: false
    })

    expect(
      await classifyCodexRpcErrorFailureKind(
        'error sending request for url (https://api.openai.com)'
      )
    ).toBe('network')
    expect(await classifyCodexRpcErrorFailureKind('HTTP 401 Unauthorized')).toBeUndefined()

    const [httpQuota, httpHtml200, http503] = await Promise.all([
      classifyHttpUsageErrorViaRust({
        status: 429,
        contentType: 'application/json',
        body: JSON.stringify({ error: { code: 'insufficient_quota', message: 'quota exceeded' } })
      }),
      classifyHttpUsageErrorViaRust({
        status: 200,
        contentType: 'text/html; charset=utf-8',
        body: '<!doctype html><html><title>Sign in</title></html>'
      }),
      classifyHttpUsageErrorViaRust({
        status: 503,
        contentType: 'text/plain',
        body: 'upstream unavailable'
      })
    ])

    expect(httpQuota).toMatchObject({
      failureKind: 'rate-limited',
      quotaExhausted: true,
      retryable: false
    })
    expect(httpHtml200).toMatchObject({
      failureKind: 'stale-token',
      htmlLoginRedirect: true
    })
    expect(http503).toMatchObject({
      failureKind: 'server',
      retryable: true
    })
  })

  test('redacts Bearer tokens, API keys, Cookies, Authorization headers, and preserves U+0085 NEL', async () => {
    const raw =
      '  Authorization: Bearer eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.secretSig12345678 ' +
      'Cookie: __Host-console_session=Fe26.2**superSecretCookieValue12345; auth=secret ' +
      'api_key=sk-ant-api03-abcdefghijklmnopqrstuvwxyz0123456789012345 ' +
      'https://alice:topsecret@proxy.example.com/v1\u0085 '

    const sanitized = await sanitizeErrorSummaryViaRust(raw, 180)
    expect(sanitized.redacted).toBe(true)
    expect(sanitized.summary.length).toBeLessThanOrEqual(180)
    expect(sanitized.summary).not.toContain('secretSig12345678')
    expect(sanitized.summary).not.toContain('superSecretCookieValue')
    expect(sanitized.summary).not.toContain('sk-ant-api03')
    expect(sanitized.summary).not.toContain('topsecret')

    const nel = await sanitizeErrorSummaryViaRust('  timeout\u0085 ', 64)
    expect(nel.summary).toBe('timeout\u0085')
  })

  test('guards production readModelStream against HTML login redirect pages disguised as SSE', async () => {
    const htmlBody =
      '<!DOCTYPE html><html><head><title>Sign in</title></head><body>SSO</body></html>'
    const response = new Response(htmlBody, {
      status: 200,
      headers: { 'content-type': 'text/event-stream' }
    })

    await expect(
      (async () => {
        for await (const _delta of readModelStream(response, 'chat-completions')) {
          // should fail before yielding
        }
      })()
    ).rejects.toThrow(/HTML login/i)
  })

  test('fails explicitly without TS fallback when tavro-rust binary is missing', async () => {
    const missingOpts = { executable: '/nonexistent/tavro-rust-missing-binary' }
    await expect(
      evaluateStreamTerminalViaRust({ format: 'sse', chunks: [], eof: true }, missingOpts)
    ).rejects.toThrow()
    await expect(
      classifyClaudeOAuthUsageErrorViaRust({ kind: 'oauth', status: 401 }, missingOpts)
    ).rejects.toThrow()
    await expect(
      classifyCodexRpcFailureKindViaRust('error sending request', missingOpts)
    ).rejects.toThrow()
    await expect(sanitizeErrorSummaryViaRust('Bearer secret', 64, missingOpts)).rejects.toThrow()
  })
})
