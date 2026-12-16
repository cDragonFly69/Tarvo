export const agentRuntimeIds = [
  'codex',
  'claude-code',
  'antigravity',
  'gemini-cli',
  'deepseek-harness',
  'opencode',
  'hermes',
  'pi',
  'cursor',
  'github-copilot',
  'grok-build',
  'generic'
] as const
export type AgentRuntimeId = (typeof agentRuntimeIds)[number]

// The persisted launcher id is also available on older remote sessions.
const launchers = new Map<string, AgentRuntimeId>([
  ...agentRuntimeIds.map((id) => [id, id] as const),
  ['claude', 'claude-code'],
  ['claude-agent-teams', 'claude-code'],
  ['gemini', 'gemini-cli'],
  ['dsh', 'deepseek-harness'],
  ['opencode2', 'opencode'],
  ['copilot', 'github-copilot'],
  ['grok', 'grok-build']
])

export function agentRuntimeId(agent: string | undefined): AgentRuntimeId {
  const normalized = agent?.trim().toLowerCase() ?? ''
  return launchers.get(normalized) ?? 'generic'
}

export const AGENT_TIMELINE_CAPABILITY_KEYS = [
  'runtimeIdentification',
  'thinkingStream',
  'thinkingSummary',
  'toolCallStreaming',
  'toolCallGrouping',
  'commandExecution',
  'fileChangeDiff',
  'webSearchAndFetch',
  'mcpToolActivity',
  'subagentActivity',
  'backgroundTaskActivity',
  'planAndTodoUpdates',
  'approvalAndQuestionPrompts',
  'errorAndInterruptDisplay',
  'completionAndDuration',
  'historyReplayFidelity'
] as const

export type AgentTimelineCapabilityKey = (typeof AGENT_TIMELINE_CAPABILITY_KEYS)[number]

export type AgentTimelineCapabilityStatus =
  | 'implemented'
  | 'partial'
  | 'unsupported-official'
  | 'unsupported-interface'
  | 'unverified'
  | 'unimplemented'

export type AgentTimelineImplementationPhase =
  | 'p0-native'
  | 'p1-native'
  | 'p1-planned'
  | 'p2-planned'
  | 'generic-fallback'

export type AgentRuntimeCapabilityDeclaration = {
  readonly runtimeId: AgentRuntimeId
  readonly displayName: string
  readonly phase: AgentTimelineImplementationPhase
  readonly nativeRendererImplemented: boolean
  readonly capabilities: Readonly<Record<AgentTimelineCapabilityKey, AgentTimelineCapabilityStatus>>
}

function unimplementedCapabilities(): Readonly<
  Record<AgentTimelineCapabilityKey, AgentTimelineCapabilityStatus>
> {
  return {
    runtimeIdentification: 'implemented',
    thinkingStream: 'unimplemented',
    thinkingSummary: 'unimplemented',
    toolCallStreaming: 'unimplemented',
    toolCallGrouping: 'unimplemented',
    commandExecution: 'unimplemented',
    fileChangeDiff: 'unimplemented',
    webSearchAndFetch: 'unimplemented',
    mcpToolActivity: 'unimplemented',
    subagentActivity: 'unimplemented',
    backgroundTaskActivity: 'unimplemented',
    planAndTodoUpdates: 'unimplemented',
    approvalAndQuestionPrompts: 'unimplemented',
    errorAndInterruptDisplay: 'unimplemented',
    completionAndDuration: 'unimplemented',
    historyReplayFidelity: 'unimplemented'
  }
}

export const AGENT_RUNTIME_CAPABILITY_DECLARATIONS: Readonly<
  Record<AgentRuntimeId, AgentRuntimeCapabilityDeclaration>
> = {
  codex: {
    runtimeId: 'codex',
    displayName: 'OpenAI Codex',
    phase: 'p0-native',
    nativeRendererImplemented: true,
    capabilities: {
      runtimeIdentification: 'implemented',
      thinkingStream: 'implemented',
      thinkingSummary: 'implemented',
      toolCallStreaming: 'implemented',
      toolCallGrouping: 'implemented',
      commandExecution: 'implemented',
      fileChangeDiff: 'implemented',
      webSearchAndFetch: 'implemented',
      mcpToolActivity: 'implemented',
      subagentActivity: 'implemented',
      backgroundTaskActivity: 'implemented',
      planAndTodoUpdates: 'implemented',
      approvalAndQuestionPrompts: 'implemented',
      errorAndInterruptDisplay: 'implemented',
      completionAndDuration: 'implemented',
      historyReplayFidelity: 'implemented'
    }
  },
  'claude-code': {
    runtimeId: 'claude-code',
    displayName: 'Anthropic Claude Code',
    phase: 'p0-native',
    nativeRendererImplemented: true,
    capabilities: {
      runtimeIdentification: 'implemented',
      thinkingStream: 'implemented',
      thinkingSummary: 'implemented',
      toolCallStreaming: 'implemented',
      toolCallGrouping: 'implemented',
      commandExecution: 'implemented',
      fileChangeDiff: 'implemented',
      webSearchAndFetch: 'implemented',
      mcpToolActivity: 'implemented',
      subagentActivity: 'implemented',
      backgroundTaskActivity: 'partial',
      planAndTodoUpdates: 'implemented',
      approvalAndQuestionPrompts: 'implemented',
      errorAndInterruptDisplay: 'implemented',
      completionAndDuration: 'implemented',
      historyReplayFidelity: 'implemented'
    }
  },
  antigravity: {
    runtimeId: 'antigravity',
    displayName: 'Google Antigravity',
    phase: 'p1-native',
    nativeRendererImplemented: true,
    capabilities: {
      runtimeIdentification: 'implemented',
      thinkingStream: 'implemented',
      thinkingSummary: 'implemented',
      toolCallStreaming: 'implemented',
      toolCallGrouping: 'implemented',
      commandExecution: 'implemented',
      fileChangeDiff: 'implemented',
      webSearchAndFetch: 'implemented',
      mcpToolActivity: 'implemented',
      subagentActivity: 'implemented',
      backgroundTaskActivity: 'partial',
      planAndTodoUpdates: 'implemented',
      approvalAndQuestionPrompts: 'implemented',
      errorAndInterruptDisplay: 'implemented',
      completionAndDuration: 'implemented',
      historyReplayFidelity: 'implemented'
    }
  },
  'gemini-cli': {
    runtimeId: 'gemini-cli',
    displayName: 'Google Gemini CLI',
    phase: 'p1-planned',
    nativeRendererImplemented: false,
    capabilities: unimplementedCapabilities()
  },
  'deepseek-harness': {
    runtimeId: 'deepseek-harness',
    displayName: 'DeepSeek Harness',
    phase: 'p1-native',
    nativeRendererImplemented: true,
    capabilities: {
      runtimeIdentification: 'implemented',
      thinkingStream: 'implemented',
      thinkingSummary: 'implemented',
      toolCallStreaming: 'implemented',
      toolCallGrouping: 'implemented',
      commandExecution: 'implemented',
      fileChangeDiff: 'implemented',
      webSearchAndFetch: 'implemented',
      mcpToolActivity: 'implemented',
      subagentActivity: 'partial',
      backgroundTaskActivity: 'unsupported-interface',
      planAndTodoUpdates: 'partial',
      approvalAndQuestionPrompts: 'implemented',
      errorAndInterruptDisplay: 'implemented',
      completionAndDuration: 'implemented',
      historyReplayFidelity: 'implemented'
    }
  },
  opencode: {
    runtimeId: 'opencode',
    displayName: 'OpenCode',
    phase: 'p1-planned',
    nativeRendererImplemented: false,
    capabilities: unimplementedCapabilities()
  },
  hermes: {
    runtimeId: 'hermes',
    displayName: 'Hermes Agent',
    phase: 'p1-planned',
    nativeRendererImplemented: false,
    capabilities: unimplementedCapabilities()
  },
  pi: {
    runtimeId: 'pi',
    displayName: 'Pi Coding Agent',
    phase: 'p1-planned',
    nativeRendererImplemented: false,
    capabilities: unimplementedCapabilities()
  },
  cursor: {
    runtimeId: 'cursor',
    displayName: 'Cursor Agent',
    phase: 'p2-planned',
    nativeRendererImplemented: false,
    capabilities: unimplementedCapabilities()
  },
  'github-copilot': {
    runtimeId: 'github-copilot',
    displayName: 'GitHub Copilot',
    phase: 'p2-planned',
    nativeRendererImplemented: false,
    capabilities: unimplementedCapabilities()
  },
  'grok-build': {
    runtimeId: 'grok-build',
    displayName: 'Grok Build',
    phase: 'p2-planned',
    nativeRendererImplemented: false,
    capabilities: unimplementedCapabilities()
  },
  generic: {
    runtimeId: 'generic',
    displayName: 'Generic Fallback',
    phase: 'generic-fallback',
    nativeRendererImplemented: false,
    capabilities: {
      runtimeIdentification: 'implemented',
      thinkingStream: 'partial',
      thinkingSummary: 'partial',
      toolCallStreaming: 'partial',
      toolCallGrouping: 'partial',
      commandExecution: 'partial',
      fileChangeDiff: 'partial',
      webSearchAndFetch: 'partial',
      mcpToolActivity: 'partial',
      subagentActivity: 'partial',
      backgroundTaskActivity: 'partial',
      planAndTodoUpdates: 'partial',
      approvalAndQuestionPrompts: 'partial',
      errorAndInterruptDisplay: 'partial',
      completionAndDuration: 'partial',
      historyReplayFidelity: 'partial'
    }
  }
}

export function agentRuntimeCapabilityDeclaration(
  runtime: AgentRuntimeId
): AgentRuntimeCapabilityDeclaration {
  return AGENT_RUNTIME_CAPABILITY_DECLARATIONS[runtime]
}
