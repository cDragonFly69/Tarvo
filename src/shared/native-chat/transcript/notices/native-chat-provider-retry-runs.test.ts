import { describe, expect, it } from 'vitest'
import type { NativeChatMessage } from '../../native-chat-types'
import { collapseProviderRetryRuns } from './native-chat-provider-retry-runs'

function retryMessage(id: string, attempt: number, maxRetries = 5): NativeChatMessage {
  return {
    id,
    role: 'system',
    source: 'transcript',
    timestamp: attempt,
    blocks: [
      {
        type: 'text',
        tone: 'warning',
        text: `Retry ${attempt} of ${maxRetries}.`,
        failure: {
          kind: 'providerRetrying',
          retry: { attempt, maxRetries, status: 429, error: 'rate_limit' }
        }
      }
    ]
  }
}

function failureMessage(id: string): NativeChatMessage {
  return {
    id,
    role: 'system',
    source: 'transcript',
    timestamp: 20,
    blocks: [
      {
        type: 'text',
        tone: 'error',
        text: "Codex couldn't finish this response.",
        failure: {
          kind: 'providerResponseFailed',
          detail: { text: 'HTTP 403 Insufficient user quota', audience: 'person' }
        }
      }
    ]
  }
}

function assistantMessage(id: string): NativeChatMessage {
  return {
    id,
    role: 'assistant',
    source: 'transcript',
    timestamp: 30,
    blocks: [{ type: 'text', text: 'Recovered answer.' }]
  }
}

describe('collapseProviderRetryRuns', () => {
  it('keeps only the latest transient retry while the run is in progress', () => {
    const rows = collapseProviderRetryRuns([
      retryMessage('retry-1', 1),
      retryMessage('retry-2', 2),
      retryMessage('retry-3', 3)
    ])
    expect(rows.map((row) => row.id)).toEqual(['retry-3'])
  })

  it('removes the transient retry when the reply recovers', () => {
    const rows = collapseProviderRetryRuns([
      retryMessage('retry-1', 1),
      retryMessage('retry-2', 2),
      assistantMessage('answer')
    ])
    expect(rows.map((row) => row.id)).toEqual(['answer'])
  })

  it('merges the retry run into the final failure instead of keeping a second row', () => {
    const rows = collapseProviderRetryRuns([
      retryMessage('retry-1', 1),
      retryMessage('retry-2', 2),
      retryMessage('retry-3', 3),
      failureMessage('failure')
    ])
    expect(rows).toHaveLength(1)
    expect(rows[0]?.id).toBe('failure')
    const block = rows[0]?.blocks[0]
    expect(block?.type).toBe('text')
    if (block?.type === 'text') {
      expect(block.providerRetry).toEqual({
        count: 3,
        attempts: [
          { attempt: 1, maxRetries: 5, status: 429, error: 'rate_limit' },
          { attempt: 2, maxRetries: 5, status: 429, error: 'rate_limit' },
          { attempt: 3, maxRetries: 5, status: 429, error: 'rate_limit' }
        ]
      })
    }
  })

  it('counts a single updated retry item by its latest attempt number', () => {
    const rows = collapseProviderRetryRuns([retryMessage('retry-5', 5), failureMessage('failure')])
    expect(rows).toHaveLength(1)
    const block = rows[0]?.blocks[0]
    expect(block?.type === 'text' ? block.providerRetry?.count : null).toBe(5)
  })

  it('clears an open retry run when the conversation is cleared', () => {
    const cleared: NativeChatMessage = {
      id: 'clear',
      role: 'system',
      source: 'transcript',
      timestamp: 15,
      blocks: [
        {
          type: 'text',
          text: 'Context cleared',
          contextClear: { operationId: 'clear-2', afterFence: 2, clearedAt: 15 }
        }
      ]
    }
    const rows = collapseProviderRetryRuns([retryMessage('retry-1', 1), cleared])
    expect(rows.map((row) => row.id)).toEqual(['clear'])
  })
})
