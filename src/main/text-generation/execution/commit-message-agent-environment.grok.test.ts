import { afterEach, describe, expect, it } from 'vitest'
import {
  setActiveGrokAuthHome,
  setActiveGrokAuthHomeResolver
} from '../../grok-accounts/active-home'
import { prepareLocalCommitMessageAgentEnv } from './commit-message-agent-environment'

afterEach(() => {
  setActiveGrokAuthHomeResolver(null)
  setActiveGrokAuthHome(null)
})

describe('prepareLocalCommitMessageAgentEnv grok home', () => {
  it('injects the active managed GROK_HOME instead of an inherited one', async () => {
    const previous = process.env.GROK_HOME
    process.env.GROK_HOME = '/tmp/inherited-grok-home'
    setActiveGrokAuthHomeResolver(null)
    setActiveGrokAuthHome('/tmp/managed-grok-home')
    try {
      const prepared = await prepareLocalCommitMessageAgentEnv('grok', undefined)
      expect(prepared.ok).toBe(true)
      if (prepared.ok) {
        expect(prepared.env?.GROK_HOME).toBe('/tmp/managed-grok-home')
      }
    } finally {
      if (previous === undefined) {
        delete process.env.GROK_HOME
      } else {
        process.env.GROK_HOME = previous
      }
    }
  })

  it('keeps the inherited GROK_HOME while System default is selected', async () => {
    const previous = process.env.GROK_HOME
    process.env.GROK_HOME = '/tmp/system-grok-home'
    setActiveGrokAuthHome(null)
    try {
      const prepared = await prepareLocalCommitMessageAgentEnv('grok', undefined)
      expect(prepared.ok).toBe(true)
      if (prepared.ok) {
        expect(prepared.env?.GROK_HOME).toBe('/tmp/system-grok-home')
      }
    } finally {
      if (previous === undefined) {
        delete process.env.GROK_HOME
      } else {
        process.env.GROK_HOME = previous
      }
    }
  })
})
