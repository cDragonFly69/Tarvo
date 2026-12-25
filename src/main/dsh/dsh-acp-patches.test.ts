import { access, type writeFile } from 'node:fs/promises'
import { dirname } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { writeDshCcSwitchProviderPatch } from './dsh-acp-patches'
import type { DshCcSwitchProviderPatch } from './dsh-cc-switch-launch-env'
import { TavroShieldBlockedError } from '../security/shield/shield-types'

const shieldLaunchMock = vi.hoisted(() => ({
  prepareShieldLaunch: vi.fn()
}))

vi.mock('../security/shield/shield-session-launch', () => ({
  prepareShieldLaunch: shieldLaunchMock.prepareShieldLaunch
}))

import { acquireAcpStructuredSession } from '../acp/session/acp-structured-acquire'
import type { AcpStructuredSessionAdapterDeps } from '../acp/session/acp-structured-session-adapter-deps'
import type { StructuredAgentSessionAcquireInput } from '../native-chat/agent-session-wire/providers/structured-agent-session-adapter'

const samplePatch: DshCcSwitchProviderPatch = [
  {
    id: 'llm-pi-ai',
    config: {
      providers: {
        kernex: {
          api: 'anthropic-messages',
          displayName: 'kernex',
          baseURL: 'http://127.0.0.1:9001',
          apiKeyEnv: 'TAVRO_DSH_CC_SWITCH_API_KEY',
          models: [{ id: 'deepseek-flash', name: 'deepseek-flash' }]
        }
      }
    }
  }
]

describe('writeDshCcSwitchProviderPatch', () => {
  it('removes the newly created temporary directory when writeFile fails', async () => {
    let createdDir = ''
    const failingWrite = vi.fn(async (targetPath: Parameters<typeof writeFile>[0]) => {
      createdDir = dirname(String(targetPath))
      throw new Error('ENOSPC: disk full')
    })

    await expect(
      writeDshCcSwitchProviderPatch(
        samplePatch,
        undefined,
        failingWrite as unknown as typeof writeFile
      )
    ).rejects.toThrow('ENOSPC: disk full')

    expect(createdDir).toContain('tavro-dsh-cc-switch-')
    await expect(access(createdDir)).rejects.toThrow()
  })
})

describe('acquireAcpStructuredSession launch.release cleanup on pre-connect errors', () => {
  function makeAcquireInput(release: () => Promise<void>, abandoned: () => boolean) {
    const deps = {
      spec: {
        agent: 'dsh',
        command: 'dsh',
        dialect: { clientCapabilities: {} },
        account: {}
      },
      resolveLaunch: vi.fn(async () => ({
        spec: {
          agent: 'dsh',
          command: 'dsh',
          dialect: { clientCapabilities: {} },
          account: {}
        },
        command: '/usr/local/bin/dsh',
        args: ['--profile', 'acp'],
        cwd: '/tmp/workspace',
        env: {},
        fullAccess: false,
        release
      })),
      connect: vi.fn()
    } as unknown as AcpStructuredSessionAdapterDeps

    const acquire = {
      identity: { sessionId: 'sess-1', cwd: '/tmp/workspace' },
      fence: 1,
      spawnToken: 'token-1',
      events: {
        append: vi.fn(),
        publish: vi.fn(),
        replace: vi.fn(),
        tryAppendTransition: vi.fn()
      }
    } as unknown as StructuredAgentSessionAcquireInput

    return {
      acquire,
      deps,
      generation: 'gen-1',
      abandoned,
      track: vi.fn(),
      onExit: vi.fn(),
      onConnectionLost: vi.fn(),
      onSettled: vi.fn(),
      forceClose: vi.fn(),
      interrupt: vi.fn()
    }
  }

  it('calls launch.release once when prepareShieldLaunch throws TavroShieldBlockedError', async () => {
    const release = vi.fn(async () => undefined)
    shieldLaunchMock.prepareShieldLaunch.mockRejectedValueOnce(
      new TavroShieldBlockedError('SHIELD_PROXY_UNREACHABLE', 'shield blocked')
    )

    await expect(
      acquireAcpStructuredSession(makeAcquireInput(release, () => false))
    ).rejects.toThrow(TavroShieldBlockedError)

    expect(release).toHaveBeenCalledTimes(1)
  })

  it('calls launch.release once when abandoned before connect binds onExit', async () => {
    const release = vi.fn(async () => undefined)
    let checks = 0
    const abandoned = () => {
      checks += 1
      return checks >= 3
    }
    shieldLaunchMock.prepareShieldLaunch.mockResolvedValueOnce({
      enabled: false,
      container: false,
      envOverlay: {},
      mapPath: (p: string) => p,
      run: <T>(fn: () => T) => fn(),
      dispose: async () => undefined
    })

    await expect(acquireAcpStructuredSession(makeAcquireInput(release, abandoned))).rejects.toThrow(
      'closed before it started'
    )

    expect(release).toHaveBeenCalledTimes(1)
  })
})
