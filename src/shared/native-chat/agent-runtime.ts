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
  ['antigravity-cli', 'antigravity'],
  ['agy', 'antigravity'],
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
  | 'p2-native'
  | 'generic-fallback'

export type AgentRuntimeCapabilityDeclaration = {
  readonly runtimeId: AgentRuntimeId
  readonly displayName: string
  readonly phase: AgentTimelineImplementationPhase
  readonly nativeRendererImplemented: boolean
  readonly capabilities: Readonly<Record<AgentTimelineCapabilityKey, AgentTimelineCapabilityStatus>>
}

type CapabilityMap = Readonly<Record<AgentTimelineCapabilityKey, AgentTimelineCapabilityStatus>>

function fillCapabilities(
  base: AgentTimelineCapabilityStatus,
  overrides?: Partial<Record<AgentTimelineCapabilityKey, AgentTimelineCapabilityStatus>>
): CapabilityMap {
  return {
    runtimeIdentification: 'implemented',
    thinkingStream: base,
    thinkingSummary: base,
    toolCallStreaming: base,
    toolCallGrouping: base,
    commandExecution: base,
    fileChangeDiff: base,
    webSearchAndFetch: base,
    mcpToolActivity: base,
    subagentActivity: base,
    backgroundTaskActivity: base,
    planAndTodoUpdates: base,
    approvalAndQuestionPrompts: base,
    errorAndInterruptDisplay: base,
    completionAndDuration: base,
    historyReplayFidelity: base,
    ...overrides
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
    capabilities: fillCapabilities('implemented')
  },
  'claude-code': {
    runtimeId: 'claude-code',
    displayName: 'Anthropic Claude Code',
    phase: 'p0-native',
    nativeRendererImplemented: true,
    capabilities: fillCapabilities('implemented', { backgroundTaskActivity: 'partial' })
  },
  antigravity: {
    runtimeId: 'antigravity',
    displayName: 'Google Antigravity',
    phase: 'p1-native',
    nativeRendererImplemented: true,
    capabilities: fillCapabilities('implemented', { backgroundTaskActivity: 'partial' })
  },
  'gemini-cli': {
    runtimeId: 'gemini-cli',
    displayName: 'Google Gemini CLI',
    phase: 'p1-native',
    nativeRendererImplemented: true,
    capabilities: fillCapabilities('implemented', {
      subagentActivity: 'unsupported-interface',
      backgroundTaskActivity: 'unsupported-interface',
      approvalAndQuestionPrompts: 'partial'
    })
  },
  'deepseek-harness': {
    runtimeId: 'deepseek-harness',
    displayName: 'DeepSeek Harness',
    phase: 'p1-native',
    nativeRendererImplemented: true,
    capabilities: fillCapabilities('implemented', {
      subagentActivity: 'partial',
      backgroundTaskActivity: 'unsupported-interface',
      planAndTodoUpdates: 'partial'
    })
  },
  opencode: {
    runtimeId: 'opencode',
    displayName: 'OpenCode',
    phase: 'p1-native',
    nativeRendererImplemented: true,
    capabilities: fillCapabilities('implemented', { backgroundTaskActivity: 'partial' })
  },
  hermes: {
    runtimeId: 'hermes',
    displayName: 'Hermes Agent',
    phase: 'p1-native',
    nativeRendererImplemented: true,
    capabilities: fillCapabilities('implemented', {
      subagentActivity: 'partial',
      backgroundTaskActivity: 'unsupported-interface',
      planAndTodoUpdates: 'partial'
    })
  },
  pi: {
    runtimeId: 'pi',
    displayName: 'Pi Coding Agent',
    phase: 'p1-native',
    nativeRendererImplemented: true,
    capabilities: fillCapabilities('implemented', {
      webSearchAndFetch: 'unsupported-official',
      mcpToolActivity: 'partial',
      subagentActivity: 'partial',
      planAndTodoUpdates: 'unsupported-official'
    })
  },
  cursor: {
    runtimeId: 'cursor',
    displayName: 'Cursor Agent',
    phase: 'p2-native',
    nativeRendererImplemented: true,
    capabilities: fillCapabilities('implemented', {
      backgroundTaskActivity: 'unsupported-interface'
    })
  },
  'github-copilot': {
    runtimeId: 'github-copilot',
    displayName: 'GitHub Copilot',
    phase: 'p2-native',
    nativeRendererImplemented: true,
    capabilities: fillCapabilities('implemented', {
      subagentActivity: 'unsupported-interface',
      backgroundTaskActivity: 'unsupported-interface',
      planAndTodoUpdates: 'unsupported-interface'
    })
  },
  'grok-build': {
    runtimeId: 'grok-build',
    displayName: 'Grok Build',
    phase: 'p2-native',
    nativeRendererImplemented: true,
    capabilities: fillCapabilities('implemented')
  },
  generic: {
    runtimeId: 'generic',
    displayName: 'Generic Fallback',
    phase: 'generic-fallback',
    nativeRendererImplemented: false,
    capabilities: fillCapabilities('partial')
  }
}

export function agentRuntimeCapabilityDeclaration(
  runtime: AgentRuntimeId
): AgentRuntimeCapabilityDeclaration {
  return AGENT_RUNTIME_CAPABILITY_DECLARATIONS[runtime]
}
