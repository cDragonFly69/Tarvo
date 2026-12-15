import { expect, it } from 'vitest'
import type { NativeChatBlock, NativeChatMessage } from '../../native-chat-types'
import { nativeChatToolFoldKind } from '../../tools/native-chat-tool-fold'
import { stripNoiseMessages } from '../messages/native-chat-noise'
import {
  appendNativeChatFoldUnit,
  buildNativeChatFoldUnit,
  nativeChatFoldUnitAccepts,
  replaceNativeChatFoldUnitMessages
} from './native-chat-fold-units'

const callBlock = (
  callId: string,
  state: 'running' | 'completed' = 'running'
): NativeChatBlock => ({
  type: 'tool-call',
  name: 'Bash',
  input: {},
  callId,
  state
})

const toolRow = (calm: string): NativeChatMessage => ({
  id: calm,
  role: 'assistant',
  timestamp: 1,
  source: 'transcript',
  blocks: [callBlock(calm)]
})

const head: NativeChatMessage = {
  id: 'head',
  role: 'assistant',
  timestamp: 0,
  source: 'transcript',
  blocks: [{ type: 'text', text: 'Run' }]
}

it('appends and revises a unit without refolding its earlier members', () => {
  const ids = new Set<string>()
  const kinds = new Map<NativeChatMessage, ReturnType<typeof nativeChatToolFoldKind>>()
  const rows: NativeChatMessage[] = []
  const register = (message: NativeChatMessage): NativeChatMessage => {
    ids.add(message.id)
    kinds.set(message, nativeChatToolFoldKind(message))
    rows.push(message)
    return message
  }
  register(head)
  let unit = buildNativeChatFoldUnit([head], ids, kinds, undefined, stripNoiseMessages)
  for (let index = 0; index < 100; index += 1) {
    const row = register(toolRow(`call-${index}`))
    unit = appendNativeChatFoldUnit(unit, [row], kinds, stripNoiseMessages)
    expect(unit.rows).toEqual(
      buildNativeChatFoldUnit(rows.slice(), ids, kinds, undefined, stripNoiseMessages).rows
    )
  }
  expect(nativeChatFoldUnitAccepts(unit, 'tool', kinds)).toBe(true)
  expect(nativeChatFoldUnitAccepts(unit, 'boundary', kinds)).toBe(false)
  const last = rows.at(-1)!
  const done: NativeChatMessage = {
    ...last,
    blocks: [
      callBlock('call-99', 'completed'),
      { type: 'tool-result', output: 'ok', callId: 'call-99' }
    ]
  }
  rows[rows.length - 1] = done
  kinds.set(done, nativeChatToolFoldKind(done))
  const swaps = new Map([[last, done]])
  unit = replaceNativeChatFoldUnitMessages(unit, swaps, ids, kinds, stripNoiseMessages)
  expect(unit.rows).toEqual(
    buildNativeChatFoldUnit(rows.slice(), ids, kinds, undefined, stripNoiseMessages).rows
  )
  expect(unit.rows[0]?.blocks).toHaveLength(102)
})

it('keeps an older unit handle immutable while its folder advances', () => {
  const ids = new Set<string>()
  const kinds = new Map<NativeChatMessage, ReturnType<typeof nativeChatToolFoldKind>>()
  const firstTool = toolRow('call-old')
  const doneTool: NativeChatMessage = {
    ...firstTool,
    blocks: [
      callBlock('call-old', 'completed'),
      { type: 'tool-result', output: 'ok', callId: 'call-old' }
    ]
  }
  for (const item of [head, firstTool, doneTool]) {
    ids.add(item.id)
    kinds.set(item, nativeChatToolFoldKind(item))
  }
  const original = buildNativeChatFoldUnit([head], ids, kinds, undefined, stripNoiseMessages)
  const originalSources = original.sources
  expect(originalSources).toEqual([head])
  const withTool = appendNativeChatFoldUnit(original, [firstTool], kinds, stripNoiseMessages)
  const withToolSources = withTool.sources
  expect(original.sources).toBe(originalSources)
  expect(original.sources).toEqual([head])
  expect(original.rows[0]?.blocks).toHaveLength(1)
  expect(withToolSources).toEqual([head, firstTool])
  const withDone = replaceNativeChatFoldUnitMessages(
    withTool,
    new Map([[firstTool, doneTool]]),
    ids,
    kinds,
    stripNoiseMessages
  )
  expect(original.sources).toBe(originalSources)
  expect(original.sources).toEqual([head])
  expect(withTool.sources).toBe(withToolSources)
  expect(withTool.sources).toEqual([head, firstTool])
  expect(withTool.rows[0]?.blocks).toHaveLength(2)
  expect(withDone.sources).toEqual([head, doneTool])
  expect(withDone.rows[0]?.blocks).toHaveLength(3)
})
