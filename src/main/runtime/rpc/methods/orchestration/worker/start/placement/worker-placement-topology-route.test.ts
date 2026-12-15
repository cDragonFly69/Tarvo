import { afterEach, expect, it, vi } from 'vitest'
import type { CcSwitchRoute } from '../../../../../../../../shared/cc-switch/cc-switch-types'

const createStructuredWorkerSession = vi.hoisted(() => vi.fn())

vi.mock('../../../structured-workers/orchestration-structured-worker-session', () => ({
  createStructuredWorkerSession
}))

import { createStructuredWorkerSessionForWorktree } from './worker-placement-topology'

afterEach(() => {
  createStructuredWorkerSession.mockReset()
})

it('passes the selected CC Switch route and model/effort into the structured worker session', async () => {
  createStructuredWorkerSession.mockResolvedValue({
    identity: { handle: 'h', sessionId: 's' },
    fence: 1
  })
  const route: CcSwitchRoute = {
    app: 'codex',
    providerId: 'account:work',
    model: 'gpt-5.5',
    effort: 'high'
  }
  const effects: Parameters<typeof createStructuredWorkerSessionForWorktree>[0]['effects'] = []
  await createStructuredWorkerSessionForWorktree({
    // SAFETY: the mocked session call only reads the fields passed through; no runtime methods run.
    runtime: {} as never,
    worktreeId: 'wt-1',
    agent: 'codex',
    dispatchId: 'dispatch-1',
    launchPreferences: { model: 'gpt-5.5', effort: 'high' },
    ccSwitchRoute: route,
    effects
  })
  expect(createStructuredWorkerSession).toHaveBeenCalledWith(
    expect.objectContaining({
      worktreeId: 'wt-1',
      agent: 'codex',
      dispatchId: 'dispatch-1',
      options: { model: 'gpt-5.5', effort: 'high' },
      ccSwitchRoute: route
    })
  )
  expect(effects).toEqual([
    {
      kind: 'terminal',
      role: 'agent',
      action: 'created',
      id: 'h',
      sessionId: 's',
      surface: 'background'
    }
  ])
})
