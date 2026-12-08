import { describe, expect, it } from 'vitest'
import {
  AGENT_SESSION_MODEL_SELECTION_PRESENTATION,
  agentSessionModelSelectionText,
  type AgentSessionModelSelection
} from '../../../../../../shared/agent-session/options/agent-session-model-selection'
import type {
  NativeChatMessage,
  NativeChatSession
} from '../../../../../../shared/native-chat/native-chat-types'
import { selectNativeChatViewState } from './native-chat-view-state'

function modelNotice(id: string, selection: AgentSessionModelSelection): NativeChatMessage {
  return {
    id,
    role: 'system',
    source: 'transcript',
    timestamp: 1000,
    blocks: [
      {
        type: 'text',
        presentation: AGENT_SESSION_MODEL_SELECTION_PRESENTATION,
        text: agentSessionModelSelectionText(selection),
        modelSelection: selection
      }
    ]
  }
}

describe('selectNativeChatViewState with unsent model selection notices', () => {
  it('stays empty when only unsent model switches exist and enters ready once a message is sent', () => {
    const medium: AgentSessionModelSelection = {
      model: 'gemini-4-carbon',
      effort: 'medium',
      source: 'client'
    }
    const high: AgentSessionModelSelection = {
      model: 'gemini-4-carbon',
      effort: 'high',
      source: 'client'
    }
    const baseSession: NativeChatSession = {
      sessionId: 's-1',
      agent: 'antigravity',
      status: 'ready',
      messages: [modelNotice('m-med', medium), modelNotice('m-high', high)]
    }
    expect(selectNativeChatViewState(baseSession)).toEqual({ kind: 'empty' })
    expect(
      selectNativeChatViewState({
        ...baseSession,
        messages: [
          ...baseSession.messages,
          {
            id: 'u1',
            role: 'user',
            source: 'transcript',
            timestamp: 1001,
            blocks: [{ type: 'text', text: 'first prompt' }]
          }
        ]
      })
    ).toEqual({ kind: 'ready', isWorking: false })
  })
})
