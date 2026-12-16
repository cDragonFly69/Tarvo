import { expect, it } from 'vitest'
import { foundAgentSessionRecord } from '../runtime/agent-session/records/agent-session-record-founding'
import type { CcSwitchRouteBinding } from '../../shared/cc-switch/cc-switch-types'
import { applySessionCcSwitchRoute } from './cc-switch-session-policy'

const binding: CcSwitchRouteBinding = {
  route: {
    app: 'codex',
    providerId: 'account:system',
    model: 'gpt-6.1-sol',
    effort: 'high'
  },
  endpointIdentity: 'a'.repeat(64)
}
const routed = foundAgentSessionRecord(
  {
    sessionId: 'session-reset-effort',
    provider: 'codex',
    location: {
      executionHostId: 'local',
      wslDistro: null,
      workspaceId: 'workspace',
      workspaceKind: 'folder'
    },
    accountHome: { variable: 'CODEX_HOME', path: '/tmp/codex-home' },
    options: { model: 'gpt-6.1-sol', effort: 'high' },
    ccSwitch: binding
  },
  { claimKeyId: 'fixture', now: 1 }
)

it('clears a routed effort only for an explicit native model pick that resets to default', () => {
  const next = applySessionCcSwitchRoute(routed, null, 2, 'gpt-6.1-sol', true, 'default')
  expect(next.ccSwitch).toBeUndefined()
  expect(next.ccSwitchReset).toBe(true)
  expect(next.modelPicked).toBe(true)
  expect(next.options).toEqual({ model: 'gpt-6.1-sol' })
  expect(() =>
    applySessionCcSwitchRoute(routed, null, 2, 'gpt-6.1-sol', undefined, 'default')
  ).toThrow('Invalid client effort selection.')
  expect(applySessionCcSwitchRoute(routed, null, 2, 'gpt-6.1-sol', true, 'medium').options).toEqual(
    { model: 'gpt-6.1-sol', effort: 'medium' }
  )
})
