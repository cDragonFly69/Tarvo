import { expect, it } from 'vitest'
import type { StructuredAgentSessionCommandRun } from '../../native-chat/agent-session-wire/providers/structured-agent-session-adapter'
import { ANTIGRAVITY_ACP_DIALECT } from '../acp-dialects/antigravity-dialect'
import type { ContentBlock } from '../generated/acp-protocol.generated'
import { AcpStructuredLane } from '../journal/acp-structured-lane'
import { AcpStructuredOptions } from '../options/acp-structured-options'
import { AcpStructuredTurns } from './acp-structured-turns'

it('rechecks command availability and refuses AGY instructions before any provider prompt', async () => {
  const options = new AcpStructuredOptions(ANTIGRAVITY_ACP_DIALECT)
  const prompts: ContentBlock[][] = []
  const errors: string[] = []
  const lane = new AcpStructuredLane({
    sessionId: 'tavro-session',
    providerSessionId: 'provider-session',
    agent: 'antigravity',
    agentName: 'Antigravity',
    generation: 'generation-1',
    dialect: ANTIGRAVITY_ACP_DIALECT,
    sink: { tryAppendTransition: () => ({ accepted: true }) },
    logger: { warn: (message) => errors.push(message), error: (message) => errors.push(message) },
    onInputAccepted: () => {},
    onFailed: (reason) => errors.push(reason)
  })
  const turns = new AcpStructuredTurns({
    connection: {
      prompt: async (blocks) => {
        prompts.push(blocks)
        return { stopReason: 'end_turn' }
      },
      cancel: async () => {}
    },
    withdrawRequests: () => {},
    lane,
    agentName: 'Antigravity',
    compaction: { spec: { compaction: 'advertised', dialect: ANTIGRAVITY_ACP_DIALECT }, options },
    now: () => 10,
    settle: () => {},
    sessionLost: (error) => errors.push(error.message)
  })
  const command: StructuredAgentSessionCommandRun = {
    clientMessageId: 'compact-1',
    turnId: 'compact:1',
    identity: { provider: 'tavro', clientMessageId: 'command-turn:1' },
    resultIdentity: { provider: 'tavro', clientMessageId: 'command-result:1' },
    running: { kind: 'turn', turnId: 'compact:1', state: 'running', startedAt: 1 }
  }
  try {
    expect(await turns.compact(command)).toMatchObject({ state: 'rejected' })
    options.adoptCommands([{ name: 'compact', description: 'Compact the conversation' }])
    for (const instructions of ['', 'keep the task and files', '\nnext prompt']) {
      expect(await turns.compact({ ...command, instructions })).toMatchObject({ state: 'rejected' })
    }
    options.adoptCommands([])
    expect(await turns.compact(command)).toMatchObject({ state: 'rejected' })
    expect(prompts).toEqual([])
    expect(turns.running).toBe(false)
    options.adoptCommands([{ name: 'compact', description: 'Compact the conversation' }])
    const dispatched = turns.compact(command)
    await expect(turns.compact({ ...command, clientMessageId: 'duplicate' })).rejects.toThrow(
      'still working'
    )
    expect(await dispatched).toEqual({ state: 'accepted', providerIdentity: null })
    expect(prompts).toEqual([[{ type: 'text', text: '/compact' }]])
    expect(errors).toEqual([])
  } finally {
    lane.dispose()
  }
})
