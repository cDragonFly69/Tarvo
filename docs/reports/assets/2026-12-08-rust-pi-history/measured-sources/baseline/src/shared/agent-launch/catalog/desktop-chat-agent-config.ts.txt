import type { TuiAgentConfigSource } from './tui-agent-config-types'

export const DESKTOP_CHAT_AGENT_CONFIG = {
  workbuddy: {
    detectCmd: 'dravion-workbuddy-acp',
    promptInjectionMode: 'argv',
    chatOnly: true
  },
  doubao: {
    detectCmd: 'dravion-doubao-acp',
    promptInjectionMode: 'argv',
    chatOnly: true
  }
} satisfies Record<string, TuiAgentConfigSource>
