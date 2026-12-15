import { describe, expect, it } from 'vitest'
import type { NativeChatBlock } from '../native-chat-types'
import {
  nativeChatToolCategoryBucket,
  summarizeNativeChatToolRun,
  summarizeNativeChatToolRunCategories
} from './native-chat-tool-run-categories'

function call(
  name: string,
  input: unknown = {},
  extra: Record<string, unknown> = {}
): NativeChatBlock {
  return { type: 'tool-call', name, input, state: 'completed', ...extra }
}

function result(output: string, isError = false): NativeChatBlock {
  return { type: 'tool-result', output, isError }
}

describe('native chat tool run categories', () => {
  it('maps tool categories into the compact summary buckets', () => {
    expect(nativeChatToolCategoryBucket('read')).toBe('read')
    expect(nativeChatToolCategoryBucket('fileChange')).toBe('edit')
    expect(nativeChatToolCategoryBucket('unknown')).toBe('command')
    expect(nativeChatToolCategoryBucket('browser')).toBe('command')
    expect(nativeChatToolCategoryBucket('search')).toBe('search')
    expect(nativeChatToolCategoryBucket('listFiles')).toBe('search')
    expect(nativeChatToolCategoryBucket('webSearch')).toBe('search')
    expect(nativeChatToolCategoryBucket('mcpToolCall')).toBe('other')
    expect(nativeChatToolCategoryBucket(null)).toBe('other')
  })

  it('counts calls per category in fixed order and omits empty buckets', () => {
    const categories = summarizeNativeChatToolRunCategories([
      { name: 'Read', input: { file_path: 'a.go' } },
      { name: 'Edit', input: { file_path: 'a.go' } },
      { name: 'bash', input: { command: 'go test ./...' } },
      { name: 'Grep', input: { pattern: 'foo' } },
      { name: 'List', input: { path: 'src' } },
      { name: 'web_search', input: { query: 'bar' } },
      { name: 'Read', input: { file_path: 'b.ts' } },
      { name: 'mcp__github__list_issues', input: {} }
    ])
    expect(categories).toEqual([
      { category: 'read', count: 2 },
      { category: 'edit', count: 1 },
      { category: 'command', count: 1 },
      { category: 'search', count: 3 },
      { category: 'other', count: 1 }
    ])
    expect(summarizeNativeChatToolRunCategories([])).toEqual([])
  })

  it('summarizes counts, steps, failures, and total duration in one pass', () => {
    const blocks: NativeChatBlock[] = [
      call('Read', { file_path: 'main.go' }, { durationMs: 20 }),
      call('Edit', { file_path: 'main.go', old_string: 'a', new_string: 'b' }, { durationMs: 80 }),
      call('bash', { command: 'go test ./...' }, { exitCode: 1, durationMs: 1200 }),
      result('fail', true),
      call('Grep', { pattern: 'needle' }, { durationMs: 5 }),
      call('List', { path: 'src' }, { durationMs: 15 }),
      call('mcp__server__tool', {})
    ]
    const summary = summarizeNativeChatToolRun(blocks, { thoughtCount: 2 })
    expect(summary.totalCalls).toBe(6)
    expect(summary.stepCount).toBe(8)
    expect(summary.failedCount).toBe(1)
    expect(summary.durationMs).toBe(1320)
    expect(summary.categories).toEqual([
      { category: 'read', count: 1 },
      { category: 'edit', count: 1 },
      { category: 'command', count: 1 },
      { category: 'search', count: 2 },
      { category: 'other', count: 1 }
    ])
  })

  it('handles an empty run and missing durations', () => {
    expect(summarizeNativeChatToolRun([])).toEqual({
      totalCalls: 0,
      stepCount: 0,
      failedCount: 0,
      interruptedCount: 0,
      durationMs: null,
      categories: []
    })
    const summary = summarizeNativeChatToolRun([call('Read', { file_path: 'x.py' })])
    expect(summary.durationMs).toBeNull()
    expect(summary.stepCount).toBe(1)
  })
})
