import type { AntigravityChatAuthConfig } from '../../../shared/agent-accounts/antigravity/antigravity-chat-auth-config'
import { chmod, mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import { homedir } from 'node:os'
import {
  isLegacyAgentSessionAccountHome,
  type AgentSessionAccountHome
} from '../../../shared/agent-session/lifecycle/accounts/agent-session-account-home'
import { resolveStructuredEnvAccountHomePath } from '../../runtime/agent-session/environment/structured-agent-account-home'
import { getActiveGrokAuthHome } from '../../grok-accounts/active-home'

type AccountPin = { accountHomeVariable: string } | { accountLocatorKind: 'opencode' }

export type AcpAccountBinding = {
  pin: AccountPin
  /** Resolves the current selection without side effects. */
  resolve(input: {
    launchEnv: NodeJS.ProcessEnv
    stateDirectory: string
  }): Promise<AgentSessionAccountHome>
  /** Throws if the pinned account belongs to another kind. */
  environment(home: AgentSessionAccountHome, env: Record<string, string>): Record<string, string>
  /** Runs before every spawn, never on reads; `listing` for a model listing, not a chat. */
  prepare?(
    env: Readonly<Record<string, string>>,
    antigravityChatAuth?: AntigravityChatAuthConfig,
    assertCurrent?: () => void,
    purpose?: 'chat' | 'listing'
  ): Promise<void>
}

export function directoryAccountBinding(
  variable: string,
  defaultHome: (homePath: string, launchEnv: NodeJS.ProcessEnv) => string | Promise<string>
): AcpAccountBinding {
  return {
    pin: { accountHomeVariable: variable },
    resolve: async ({ launchEnv }) => ({
      variable,
      path: await resolveStructuredEnvAccountHomePath({
        launchEnv,
        variable,
        defaultPath: (homePath) => defaultHome(homePath, launchEnv)
      })
    }),
    environment: (home, env) => {
      if (!isLegacyAgentSessionAccountHome(home) || home.variable !== variable) {
        throw new Error(`sessions of this agent pin ${variable}`)
      }
      return { ...env, [variable]: home.path }
    }
  }
}

/**
 * Grok's account home follows the selected Tavro account: a managed account's isolated GROK_HOME
 * when one is active, otherwise the host's own ~/.grok (or a launch-env override).
 */
export function grokAccountBinding(): AcpAccountBinding {
  return {
    pin: { accountHomeVariable: 'GROK_HOME' },
    resolve: async ({ launchEnv }) => {
      const active = await getActiveGrokAuthHome()
      // A saved account always wins. An inherited or launch-env GROK_HOME must not point the
      // session at another login while that account is selected.
      if (active) {
        return { variable: 'GROK_HOME', path: active }
      }
      return {
        variable: 'GROK_HOME',
        path: await resolveStructuredEnvAccountHomePath({
          launchEnv,
          variable: 'GROK_HOME',
          // System default follows an explicit launch override, not a GROK_HOME this desktop inherited.
          processEnv: {},
          defaultPath: () => join(homedir(), '.grok')
        })
      }
    },
    environment: (home, env) => {
      if (!isLegacyAgentSessionAccountHome(home) || home.variable !== 'GROK_HOME') {
        throw new Error('sessions of this agent pin GROK_HOME')
      }
      return { ...env, GROK_HOME: home.path }
    }
  }
}

/** Restricts plaintext sign-in folders to their owner before every spawn. */
export function hostFolderAccountBinding(
  variable: string,
  folderName: string,
  privateSubfolders: readonly string[]
): AcpAccountBinding {
  const { pin, environment } = directoryAccountBinding(variable, () => folderName)
  return {
    pin,
    resolve: async ({ stateDirectory }) => ({ variable, path: join(stateDirectory, folderName) }),
    environment,
    prepare: async (env) => {
      const home = env[variable]
      if (!home) {
        throw new Error(`${variable} is not set`)
      }
      for (const path of [home, ...privateSubfolders.map((name) => join(home, name))]) {
        await mkdir(path, { recursive: true, mode: 0o700 })
        await chmod(path, 0o700)
      }
    }
  }
}
