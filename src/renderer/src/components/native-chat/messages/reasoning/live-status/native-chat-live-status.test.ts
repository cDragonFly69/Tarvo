import { describe, expect, it } from 'vitest'
import type { Translate } from '@/i18n/use-translate'
import type { NativeChatLiveLine } from '../../../../../../../shared/native-chat/transcript/row-content/native-chat-live-line'
import { codexOrbFigures } from '../codex-orb-figures'
import { THINKING_ORB_VARIANTS } from '../thinking-orbs-types'
import type { NativeChatActivityOrbLook } from '../native-chat-activity-phase'
import { describeNativeChatLiveStatus } from './native-chat-live-status'

const t: Translate = (_key, fallback, values = {}) =>
  Object.entries(values).reduce(
    (words, [name, value]) => words.replaceAll(`{{${name}}}`, String(value)),
    typeof fallback === 'string' ? fallback : ''
  )

const IDLE_LINE: NativeChatLiveLine = {
  thinking: false,
  stopping: false,
  activityText: null,
  reasoning: null
}
const runningTests: NativeChatLiveLine['activeTool'] = {
  block: {
    type: 'tool-call',
    callId: 'c',
    name: 'bash',
    input: { command: 'pnpm test' },
    state: 'running'
  },
  since: 9000
}
const status = (line: Partial<NativeChatLiveLine>) =>
  describeNativeChatLiveStatus({ ...IDLE_LINE, ...line }, 'Claude', t)

describe('live status words', () => {
  it('never calls waiting or replying thinking', () => {
    expect(status({ stage: { kind: 'waiting' } }).label).toBe('Waiting for Claude')
    expect(status({ stage: { kind: 'replying', since: 5 } })).toMatchObject({
      label: 'Replying',
      since: 5
    })
    expect(status({ stage: { kind: 'between', since: null } }).label).toBe('Thinking')
  })

  it('names the running call over what a provider last said, and compaction over both', () => {
    expect(status({ activeTool: runningTests, activityText: 'Drafting a response' })).toMatchObject(
      { label: 'Running', detail: 'pnpm test', code: true, since: 9000 }
    )
    expect(
      status({ activeTool: runningTests, activityText: 'Compacting the conversation' }).look.phase
    ).toBe('compacting')
    expect(status({ activeTool: runningTests, stopping: true }).label).toBe('Stopping…')
  })

  it('drops a step Codex still names after it ended, and keeps its thought headline as detail', () => {
    const between = { kind: 'between', since: null } as const
    expect(status({ stage: between, activityText: 'Running a command' }).label).toBe('Thinking')
    expect(status({ thinking: true, activityText: 'Checking the login handler' })).toMatchObject({
      label: 'Thinking',
      detail: 'Checking the login handler'
    })
  })
})

it('gives every one of the 23 Codex looks something to stand for', () => {
  const browser = THINKING_ORB_VARIANTS.using.map((variant): NativeChatActivityOrbLook => ({
    phase: 'using',
    variant
  }))
  const looks: NativeChatActivityOrbLook[] = [
    status({ stage: { kind: 'waiting' } }).look,
    { phase: 'idle', variant: 'blink' },
    status({ thinking: true }).look,
    status({ activityText: 'Updating the plan' }).look,
    status({ activeTool: runningTests }).look,
    status({ stage: { kind: 'replying', since: null } }).look,
    { phase: 'searching', variant: 'default' },
    status({ activityText: 'Searching the web' }).look,
    { phase: 'working', action: 'service' },
    status({ activityText: 'Coordinating with another agent' }).look,
    status({ activityText: 'Waiting for 5s' }).look,
    status({ stage: { kind: 'retrying', rowId: 'r', attempt: 1 } }).look,
    status({ stage: { kind: 'retrying', rowId: 'r', attempt: 2 } }).look,
    status({ activityText: 'Compacting the conversation' }).look,
    ...browser
  ]
  const shown = new Set(
    looks.flatMap((look) => codexOrbFigures(look).map((orb) => `${orb.state}:${orb.variant}`))
  )
  expect([...shown].toSorted()).toEqual(
    Object.entries(THINKING_ORB_VARIANTS)
      .flatMap(([state, variants]) => variants.map((variant) => `${state}:${variant}`))
      .toSorted()
  )
  expect(shown.size).toBe(23)
})
