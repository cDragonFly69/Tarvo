import { expect, it } from 'vitest'
import type { NativeChatBlock, NativeChatMessage } from '../native-chat-types'
import { nativeChatToolFoldKind } from './native-chat-tool-fold'
import { IncrementalToolFold } from './native-chat-tool-fold-incremental'

// Perf contract (2026-12-15 perf2 P0): a long tool run must not rescan old members when appending
// or revising one tool message's status; a full fold or whole-group rebuild reads every old block.
it('appends and revises a long tool run without reading earlier message blocks', () => {
  let oldBlockReads = 0
  const instrumented = (index: number, blocks: NativeChatBlock[]): NativeChatMessage => {
    const message: NativeChatMessage = {
      id: `tool-${index}`,
      role: 'assistant',
      timestamp: 1 + index,
      source: 'transcript',
      journalPosition: { sequence: index + 1, index: 0 },
      blocks: []
    }
    Object.defineProperty(message, 'blocks', {
      enumerable: true,
      configurable: true,
      get: () => {
        oldBlockReads += 1
        return blocks
      }
    })
    return message
  }
  const head: NativeChatMessage = {
    id: 'head',
    role: 'assistant',
    timestamp: 0,
    source: 'transcript',
    blocks: [{ type: 'text', text: 'Run' }]
  }
  const folder = new IncrementalToolFold({ kindOf: nativeChatToolFoldKind })
  folder.append(head)
  const messages: NativeChatMessage[] = []
  for (let index = 0; index < 1000; index += 1) {
    const message = instrumented(index, [
      {
        type: 'tool-call',
        name: 'Read',
        input: { path: `file-${index}` },
        callId: `call-${index}`,
        state: 'running'
      }
    ])
    messages.push(message)
    folder.append(message, 'tool')
  }
  oldBlockReads = 0
  const tail = messages.at(-1)!
  const completedTail: NativeChatMessage = {
    id: tail.id,
    role: tail.role,
    timestamp: tail.timestamp,
    source: tail.source,
    journalPosition: tail.journalPosition,
    blocks: [
      {
        type: 'tool-call',
        name: 'Read',
        input: { path: 'file-999' },
        callId: 'call-999',
        state: 'completed'
      },
      { type: 'tool-result', output: 'ok', callId: 'call-999' }
    ]
  }
  expect(folder.replace(tail, completedTail, 'tool')).toBe(true)
  const middle = messages[500]!
  const updatedMiddle: NativeChatMessage = {
    id: middle.id,
    role: middle.role,
    timestamp: middle.timestamp,
    source: middle.source,
    journalPosition: middle.journalPosition,
    blocks: [
      {
        type: 'tool-call',
        name: 'Read',
        input: { path: 'file-500' },
        callId: 'call-500',
        state: 'completed'
      }
    ]
  }
  expect(folder.replace(middle, updatedMiddle, 'tool')).toBe(true)
  const next: NativeChatMessage = {
    id: 'tool-1000',
    role: 'assistant',
    timestamp: 2000,
    source: 'transcript',
    journalPosition: { sequence: 2001, index: 0 },
    blocks: [
      {
        type: 'tool-call',
        name: 'Read',
        input: { path: 'file-1000' },
        callId: 'call-1000',
        state: 'running'
      }
    ]
  }
  folder.append(next, 'tool')
  const rows = folder.projection().rows
  expect(rows).toHaveLength(1)
  expect(rows[0]?.blocks).toHaveLength(1003)
  expect(oldBlockReads).toBe(0)
})
