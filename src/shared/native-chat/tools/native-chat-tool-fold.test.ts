import { expect, it } from 'vitest'
import type { NativeChatBlock, NativeChatMessage } from '../native-chat-types'
import type { NativeChatOrphanOrigin } from './native-chat-folded-tool-results'
import { foldToolMessages, nativeChatToolFoldKind } from './native-chat-tool-fold'
import { IncrementalToolFold } from './native-chat-tool-fold-incremental'

const message = (
  id: string,
  role: NativeChatMessage['role'],
  blocks: NativeChatBlock[],
  extra: Partial<NativeChatMessage> = {}
): NativeChatMessage => ({
  id,
  role,
  blocks,
  timestamp: 1,
  source: 'transcript',
  journalPosition: { sequence: Number(id.replace(/\D/g, '') || 0) + 1, index: 0 },
  ...extra
})

const assistantText = (id: string, text = 'Working'): NativeChatMessage =>
  message(id, 'assistant', [{ type: 'text', text }])

const callBlock = (callId: string, state: 'running' | 'completed' | 'failed' = 'running') =>
  ({ type: 'tool-call', name: 'Read', input: {}, callId, state }) as const

const resultBlock = (callId: string, output = 'ok', isError = false) =>
  ({ type: 'tool-result', output, callId, isError }) as const

const harnessText = '<system-reminder>tool sidecar</system-reminder>'

it('matches full foldToolMessages for 1,000 tool calls across append and status revisions', () => {
  const head = assistantText('head')
  const folder = new IncrementalToolFold({ kindOf: nativeChatToolFoldKind })
  const messages: NativeChatMessage[] = [head]
  folder.append(head)
  for (let index = 0; index < 1000; index += 1) {
    const callId = `call-${index}`
    const running = message(`tool${index}`, 'assistant', [callBlock(callId)])
    messages.push(running)
    folder.append(running, 'tool')
    expect(folder.projection().rows).toEqual(foldToolMessages(messages))
    const done = {
      ...running,
      blocks: [
        callBlock(callId, 'completed'),
        resultBlock(callId, `output ${index}`)
      ] as NativeChatBlock[]
    }
    messages[messages.length - 1] = done
    expect(folder.replace(running, done, 'tool')).toBe(true)
    expect(folder.projection().rows).toEqual(foldToolMessages(messages))
  }
  const rows = folder.projection().rows
  expect(rows).toHaveLength(1)
  expect(rows[0]?.blocks).toHaveLength(2001)
})

it('matches full fold for sidecars, unpaired results, revisions, and orphan origins', () => {
  const reserved = new Set(['unpaired-tool-results:["sidecar2",0]'])
  const folder = new IncrementalToolFold({
    kindOf: nativeChatToolFoldKind,
    allocatedIds: reserved
  })
  const messages: NativeChatMessage[] = []
  const append = (item: NativeChatMessage): void => {
    messages.push(item)
    folder.append(item, nativeChatToolFoldKind(item))
    expect(folder.projection().rows).toEqual(foldToolMessages(messages, reserved))
  }
  const head = assistantText('head')
  append(head)
  const sidecar = message(
    'sidecar2',
    'user',
    [{ type: 'text', text: harnessText }, resultBlock('missing', 'orphaned result')],
    { journalPosition: { sequence: 2, index: 0 } }
  )
  append(sidecar)
  const originsFromFold = (): NativeChatOrphanOrigin[] => {
    const origins: NativeChatOrphanOrigin[] = []
    foldToolMessages(messages, reserved, undefined, (origin) => origins.push(origin))
    return origins
  }
  expect(folder.projection().orphans).toEqual(originsFromFold())
  expect(folder.projection().orphans[0]?.row.id).toContain('"sidecar2",1')
  const tool = message('tool3', 'assistant', [callBlock('a'), resultBlock('b', 'x')])
  append(tool)
  const revisedTool = {
    ...tool,
    blocks: [callBlock('a', 'completed'), resultBlock('a', 'paired'), resultBlock('b', 'y')]
  }
  messages[messages.length - 1] = revisedTool
  expect(folder.replace(tool, revisedTool, 'tool')).toBe(true)
  expect(folder.projection().rows).toEqual(foldToolMessages(messages, reserved))
  expect(folder.projection().orphans).toEqual(originsFromFold())
  const revisedHead = assistantText('head', 'Working on two lines')
  messages[0] = revisedHead
  expect(folder.replace(head, revisedHead, 'assistant')).toBe(true)
  expect(folder.projection().rows).toEqual(foldToolMessages(messages, reserved))
  expect(folder.replace(head, revisedHead, 'assistant')).toBe(false)
})

it('replaces the head prose and resets cleanly without carrying old session state', () => {
  const folder = new IncrementalToolFold({ kindOf: nativeChatToolFoldKind })
  const head = assistantText('head', 'before')
  const sidecar = message('side', 'user', [
    { type: 'text', text: harnessText },
    resultBlock('x', 'r')
  ])
  const messages = [head, sidecar]
  folder.appendMany(messages)
  const updatedHead = assistantText('head', 'after with more blocks')
  messages[0] = updatedHead
  expect(folder.replace(head, updatedHead, 'assistant')).toBe(true)
  expect(folder.projection().rows).toEqual(foldToolMessages(messages))
  folder.reset()
  const nextMessages = [
    assistantText('new-head'),
    message('new-tool', 'assistant', [callBlock('n'), resultBlock('n', 'done')])
  ]
  folder.appendMany(nextMessages)
  expect(folder.projection().rows).toEqual(foldToolMessages(nextMessages))
})
