// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, it } from 'vitest'
import { createNonSecureContextUuid } from '../../../../../shared/identifiers/non-secure-context-uuid'
import { resolveStructuredAgentSessionCreateRoute } from '../../../../../main/runtime/rpc/methods/structured-sessions/creation/structured-agent-session-create-route'
import {
  cleanupCreateMessageFixture,
  created,
  createParams,
  deferred,
  mocks,
  resetCreateMessageFixture
} from './structured-agent-session-launch-create-message.test-fixture'
import { startStructuredAgentLaunch } from './structured-agent-session-launch'
import { holdStructuredAgentSessionLaunchOption } from './structured-agent-session-launch-options'

let restore: () => void
beforeEach(() => {
  restore = resetCreateMessageFixture()
})
afterEach(() => cleanupCreateMessageFixture(restore))

const localResolved = {
  agent: 'codex',
  location: {
    executionHostId: 'local' as const,
    wslDistro: null,
    workspaceId: 'workspace-1',
    workspaceKind: 'folder' as const
  }
}

it('keeps routed API launch options aligned with ccSwitchRoute when route omits effort', async () => {
  const gate = deferred<boolean>()
  mocks.call.mockImplementation(async (_target, method) => {
    if (method === 'agentSession.create') {
      return created()
    }
    throw new Error(`Unexpected host call: ${method}`)
  })
  const route = {
    app: 'codex' as const,
    providerId: `ccs-${'c'.repeat(64)}`,
    model: 'gemini-4-neon'
  }
  const launch = startStructuredAgentLaunch('workspace-1', 'codex', {
    requestId: createNonSecureContextUuid(),
    executionHostId: 'local',
    createAfter: gate.promise,
    launchOptions: { model: 'gemini-4-neon', effort: 'medium' },
    ccSwitchRoute: route
  })
  mocks.inventory.mockResolvedValue([
    { worktree: 'workspace-1', tabs: [{ type: 'agent-session', sessionId: launch.sessionId }] }
  ])
  holdStructuredAgentSessionLaunchOption(launch.sessionId, 'effort', 'high')
  gate.resolve(true)
  await launch.launchResult

  const sent = createParams()
  expect(sent.ccSwitchRoute).toEqual(route)
  expect(sent.optionsMode).toBe('replace-model-selection')
  expect(sent.options?.model).toBe('gemini-4-neon')
  expect(sent.options?.effort).toBeUndefined()

  const binding = { route, endpointIdentity: 'd'.repeat(64) }
  await expect(
    resolveStructuredAgentSessionCreateRoute(
      { ...sent, atRest: true },
      localResolved,
      sent.options,
      false,
      async () => binding
    )
  ).resolves.toEqual(binding)
})

it('preserves supported route effort across create params and backend route validation', async () => {
  mocks.call.mockImplementation(async (_target, method) => {
    if (method === 'agentSession.create') {
      return created()
    }
    throw new Error(`Unexpected host call: ${method}`)
  })
  const route = {
    app: 'codex' as const,
    providerId: `ccs-${'e'.repeat(64)}`,
    model: 'gpt-5.4',
    effort: 'high'
  }
  const launch = startStructuredAgentLaunch('workspace-1', 'codex', {
    requestId: createNonSecureContextUuid(),
    executionHostId: 'local',
    launchOptions: { model: 'gpt-5.4', effort: 'high' },
    ccSwitchRoute: route
  })
  mocks.inventory.mockResolvedValue([
    { worktree: 'workspace-1', tabs: [{ type: 'agent-session', sessionId: launch.sessionId }] }
  ])
  await launch.launchResult

  const sent = createParams()
  expect(sent.ccSwitchRoute).toEqual(route)
  expect(sent.optionsMode).toBe('replace-model-selection')
  expect(sent.options?.model).toBe('gpt-5.4')
  expect(sent.options?.effort).toBe('high')

  const binding = { route, endpointIdentity: 'f'.repeat(64) }
  await expect(
    resolveStructuredAgentSessionCreateRoute(
      { ...sent, atRest: true },
      localResolved,
      sent.options,
      false,
      async () => binding
    )
  ).resolves.toEqual(binding)
})
