import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { grokAccountBinding } from './acp-account-binding'
import {
  isLegacyAgentSessionAccountHome,
  type AgentSessionAccountHome
} from '../../../shared/agent-session/lifecycle/accounts/agent-session-account-home'
import {
  setActiveGrokAuthHome,
  setActiveGrokAuthHomeResolver
} from '../../grok-accounts/active-home'

const roots: string[] = []
function scratch(): string {
  const dir = mkdtempSync(join(tmpdir(), 'grok-acp-binding-'))
  roots.push(dir)
  return dir
}

afterEach(() => {
  setActiveGrokAuthHomeResolver(null)
  setActiveGrokAuthHome(null)
  for (const dir of roots.splice(0)) {
    rmSync(dir, { recursive: true, force: true })
  }
})

function legacy(home: AgentSessionAccountHome): { variable: string; path: string } {
  if (!isLegacyAgentSessionAccountHome(home)) {
    throw new Error('expected a single-directory account binding')
  }
  return home
}

describe('grokAccountBinding', () => {
  it('pins GROK_HOME to the selected managed account home and passes it to the launch env', async () => {
    const managed = scratch()
    setActiveGrokAuthHomeResolver(null)
    setActiveGrokAuthHome(managed)
    const binding = grokAccountBinding()
    expect(binding.pin).toEqual({ accountHomeVariable: 'GROK_HOME' })

    const home = await binding.resolve({ launchEnv: {}, stateDirectory: scratch() })
    expect(home).toEqual({ variable: 'GROK_HOME', path: managed })

    const env = binding.environment(legacy(home), { PATH: '/usr/bin' })
    expect(env.GROK_HOME).toBe(managed)
    expect(env.PATH).toBe('/usr/bin')
  })

  it('falls back to the host ~/.grok login when System default is active', async () => {
    setActiveGrokAuthHome(null)
    const binding = grokAccountBinding()
    const home = await binding.resolve({ launchEnv: {}, stateDirectory: scratch() })
    const legacyHome = legacy(home)
    expect(legacyHome.variable).toBe('GROK_HOME')
    expect(legacyHome.path.endsWith(join('.grok'))).toBe(true)
  })

  it('ignores an inherited GROK_HOME so the selected account still wins', async () => {
    const managed = scratch()
    const inherited = scratch()
    const previous = process.env.GROK_HOME
    process.env.GROK_HOME = inherited
    try {
      setActiveGrokAuthHomeResolver(null)
      setActiveGrokAuthHome(managed)
      const home = await grokAccountBinding().resolve({ launchEnv: {}, stateDirectory: 'x' })
      expect(legacy(home).path).toBe(managed)
    } finally {
      if (previous === undefined) {
        delete process.env.GROK_HOME
      } else {
        process.env.GROK_HOME = previous
      }
    }
  })

  it('keeps the managed account when launch env also sets GROK_HOME', async () => {
    const managed = scratch()
    const explicit = scratch()
    setActiveGrokAuthHome(managed)
    const binding = grokAccountBinding()
    const home = await binding.resolve({ launchEnv: { GROK_HOME: explicit }, stateDirectory: 'x' })
    expect(legacy(home).path).toBe(managed)
    expect(binding.environment(legacy(home), {}).GROK_HOME).toBe(managed)
  })

  it('uses an explicit launch-env GROK_HOME only while System default is active', async () => {
    const explicit = scratch()
    setActiveGrokAuthHome(null)
    const home = await grokAccountBinding().resolve({
      launchEnv: { GROK_HOME: explicit },
      stateDirectory: 'x'
    })
    expect(legacy(home).path).toBe(explicit)
  })
})
