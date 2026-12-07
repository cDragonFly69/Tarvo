import { expect, test, vi } from 'vitest'
import type { runProcess } from '@tavro/process-host'
import { AGENT_ENVIRONMENT_SETTINGS_SECTIONS } from '../../shared/agent-environment/agent-environment-types'
import { AgentEnvironmentOpenSettingsParams } from '../../shared/rpc-contract/host-management/agent-environment-params'
import { openAgentEnvironmentSettings } from './agent-environment-settings'

test.each(AGENT_ENVIRONMENT_SETTINGS_SECTIONS)(
  'opens only the fixed macOS %s destination',
  async (section) => {
    const run = vi.fn(async (_request: Parameters<typeof runProcess>[0]) => ({
      code: 0,
      timedOut: false,
      outputTruncated: false
    }))
    await openAgentEnvironmentSettings(section, { platform: 'darwin', run })
    expect(run).toHaveBeenCalledOnce()
    expect(run.mock.calls[0]?.[0]).toMatchObject({
      program: '/usr/bin/open',
      args: [expect.stringMatching(/^x-apple\.systempreferences:com\.apple\./)],
      timeoutMs: 10_000
    })
  }
)

test('rejects arbitrary destinations and extra command fields at the RPC boundary', () => {
  expect(
    AgentEnvironmentOpenSettingsParams.safeParse({ section: 'https://example.com' }).success
  ).toBe(false)
  expect(
    AgentEnvironmentOpenSettingsParams.safeParse({ section: 'network', command: 'sh' }).success
  ).toBe(false)
})

test.each(['linux', 'win32'] as const)('does not launch anything on %s', async (platform) => {
  const run = vi.fn()
  await expect(openAgentEnvironmentSettings('network', { platform, run })).rejects.toThrow(
    'only on macOS'
  )
  expect(run).not.toHaveBeenCalled()
})

test('surfaces failure rather than claiming the settings opened', async () => {
  const run = vi.fn(async () => ({ code: 1, timedOut: false, outputTruncated: false }))
  await expect(
    openAgentEnvironmentSettings('network', { platform: 'darwin', run })
  ).rejects.toThrow('Could not open')
})
