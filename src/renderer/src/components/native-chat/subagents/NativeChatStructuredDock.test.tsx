// @vitest-environment happy-dom
import '@testing-library/jest-dom/vitest'
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'

const feed = vi.hoisted((): { approvals: unknown[]; crew: unknown } => ({
  approvals: [],
  crew: null
}))
vi.mock('../worker-approvals/native-chat-worker-approval-feed', () => ({
  useNativeChatPinnedWorkerApprovals: () => feed.approvals
}))
vi.mock('../../orchestration-crew/use-native-chat-crew', async () => {
  const { createContext } = await import('react')
  return { NativeChatCrewContext: createContext(null), useNativeChatCrew: () => feed.crew }
})
vi.mock('../worker-approvals/NativeChatWorkerApprovals', () => ({
  NativeChatWorkerApprovalStack: ({ approvals }: { approvals: unknown[] }) => (
    <div data-testid="approvals">{approvals.length}</div>
  )
}))
const { BotDispatchContext } = await import('../../bots/dispatches/bot-dispatches-model')
const { NativeChatStructuredDock } = await import('./NativeChatStructuredDock')
afterEach(() => {
  feed.approvals = []
  feed.crew = null
  cleanup()
})

const EMPTY_BOT_DISPATCHES = {
  running: [],
  needsYou: [],
  completed: [],
  active: [],
  activeCount: 0,
  totalCount: 0
}

const dock = (overrides?: {
  hasWork?: boolean
  hasLocalWork?: boolean
  hasUnifiedHeaderTaskPill?: boolean
}) => (
  <NativeChatStructuredDock
    hasWork={overrides?.hasWork ?? false}
    hasLocalWork={overrides?.hasLocalWork}
    hasUnifiedHeaderTaskPill={overrides?.hasUnifiedHeaderTaskPill}
    strip={<div data-testid="strip" />}
    target={{ kind: 'local' }}
    party="tavro_session_id:11111111-1111-4111-8111-111111111111"
    isVisible
  />
)

it('shows a worker prompt in a chat with no listed work, and nothing without one', () => {
  feed.approvals = []
  const { rerender, container } = render(dock())
  expect(container).toBeEmptyDOMElement()
  // A remote host without dock presence, or a cold start, still has the worker's open prompt.
  feed.approvals = [{ approval: { approvalId: 'apr_1', state: 'open' } }]
  rerender(dock())
  expect(screen.getByTestId('approvals')).toHaveTextContent('1')
  expect(screen.queryByTestId('strip')).toBeNull()
})

it('keeps the strip visible on non-home bot tabs inside BotDispatchContext', () => {
  render(
    <BotDispatchContext value={EMPTY_BOT_DISPATCHES}>
      {dock({ hasWork: true, hasLocalWork: false, hasUnifiedHeaderTaskPill: false })}
    </BotDispatchContext>
  )
  expect(screen.getByTestId('strip')).toBeInTheDocument()
})

it('suppresses redundant worker-only strip on bot home chat but preserves local subagent and crew strips', () => {
  const { rerender } = render(
    <BotDispatchContext value={EMPTY_BOT_DISPATCHES}>
      {dock({ hasWork: true, hasLocalWork: false, hasUnifiedHeaderTaskPill: true })}
    </BotDispatchContext>
  )
  expect(screen.queryByTestId('strip')).toBeNull()

  rerender(
    <BotDispatchContext value={EMPTY_BOT_DISPATCHES}>
      {dock({ hasWork: true, hasLocalWork: true, hasUnifiedHeaderTaskPill: true })}
    </BotDispatchContext>
  )
  expect(screen.getByTestId('strip')).toBeInTheDocument()

  feed.crew = { summary: { needsYou: false } }
  rerender(
    <BotDispatchContext value={EMPTY_BOT_DISPATCHES}>
      {dock({ hasWork: false, hasLocalWork: false, hasUnifiedHeaderTaskPill: true })}
    </BotDispatchContext>
  )
  expect(screen.getByTestId('strip')).toBeInTheDocument()
})
