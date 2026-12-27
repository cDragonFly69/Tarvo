import type { NativeChatMcpTrayState } from '@/components/native-chat/mcp/use-native-chat-mcp-tray'
import type { CaptureStructuredAgentSessionPresentation } from '../../session/structured/writes/use-structured-agent-session-mutate'
import type { AgentSessionConversationCommand } from '../../../../../../shared/agent-session/conversation-context/agent-session-conversation-command'
import type { NativeChatComposerImageAttachment } from '../../attachments/chips/native-chat-image-attachment'
import type { StructuredAgentSessionSendRequest } from '../../session/structured/delivery/structured-agent-session-send-slot'
import type { NativeChatSendFollowUp } from '../../../../../../shared/native-chat/input/composer/native-chat-follow-up-behavior'
import type { StructuredAgentSessionCommandOutcome } from '../../../../../../shared/agent-session/view/structured-agent-session-composer'
import type {
  SessionOptionsSurface,
  SessionOptionDescriptor
} from '../../../../../../shared/native-chat/input/native-chat-session-options'
import type { NativeChatOptionPickerRequest } from '../../session/options/controls/native-chat-option-picker-request'
import type {
  AgentSessionPromptSuggestion,
  AgentSessionSlashCommand
} from '../../../../../../shared/agent-session/agent-session-wire'
import type { StructuredAgentContextUsage } from '../../../../../../shared/agent-session/conversation-context/structured-agent-session-context-usage'
import type { NativeChatTurnTelemetry } from '../../usage/native-chat-turn-telemetry'
import type { AgentJournalRenderItem } from '../../../../../../shared/agent-session/journal/agent-session-journal-types'
import type { NativeChatComposerErrorDetail } from '../controls/native-chat-composer-error-detail'
import type { NativeChatSideChat } from '../../messages/actions/use-native-chat-side-chat'

export type NativeChatStructuredComposerTransport = {
  capturePresentation: CaptureStructuredAgentSessionPresentation
  conversationCommands?: readonly AgentSessionConversationCommand[]
  compactInstructions?: boolean
  send: (
    text: string,
    attachments: readonly NativeChatComposerImageAttachment[],
    request?: StructuredAgentSessionSendRequest
  ) => boolean | 'queued' | Promise<boolean>
  /** A send is out: Send stays disabled, and a send returns false, until it settles. */
  sendOut?: boolean
  /** Send is held for this reason, which the disabled button says. */
  sendBlockedReason?: string
  /** What a plain send does now, and whether Cmd/Ctrl+Enter would send it the other way. */
  sendFollowUp?: NativeChatSendFollowUp
  /** `onSent` fires once a conversation command leaves for the host, before its reply. */
  dispatchCommand: (
    text: string,
    onSent?: () => void
  ) => Promise<StructuredAgentSessionCommandOutcome>
  optionsSurface: SessionOptionsSurface
  optionSnapshot: SessionOptionDescriptor[]
  optionPickerRequest?: NativeChatOptionPickerRequest | null
  /** Use host-reported slash commands, falling back to curated catalogs for older hosts. */
  sessionCommands?: readonly AgentSessionSlashCommand[]
  /** Request command refresh; updated choices arrive through sessionCommands. */
  refreshCommands?: () => void
  setCommandsMenuOpen?: (open: boolean) => void
  /** The open menu's host read is in flight; an empty filter may still fill in. */
  commandsChecking?: boolean
  /** False when the agent takes no image input, as its host registered it. */
  acceptsImages?: boolean
  /** The session's context usage; null until the journal can state it. */
  contextUsage?: StructuredAgentContextUsage | null
  /** Latest root turn cache read & output throughput for the composer footer. */
  turnTelemetry?: NativeChatTurnTelemetry | null
  /** Root session journal items used to aggregate multi-model session usage in the footer popover. */
  journalItems?: readonly AgentJournalRenderItem[]
  /** The agent's guess at the next prompt, absent while a queued message will be sent next. */
  promptSuggestion?: AgentSessionPromptSuggestion | null
  /** Presentation owner of a staged composer; its transport and attachments remain local. */
  pendingCreationId?: string
  worktreeId?: string
  /** Present only where the host can set this session's goal. */
  threadGoal?: { setObjective: (objective: string) => Promise<boolean> }
  /** `/btw`; absent where Tavro can't fork this chat, so the command stays the agent's. */
  sideChat?: NativeChatSideChat
  /** Present only where the host can read this chat's Codex account usage. */
  accountUsage?: { open: () => void }
  /** Present only where the host manages this agent's MCP servers; `/mcp` opens Tavro's MCP tray. */
  mcpPanel?: NativeChatMcpTrayState
  /** Present only where this chat can fork; `run` answers with a notice when it didn't fork. */
  fork?: { run: () => string | null }
  onError: (message: string | null, detail?: NativeChatComposerErrorDetail) => void
  /** A local send: brings the latest into view at the press, not when the host answers. */
  onSubmitted?: () => void
  /** At the press, the reveal to run once the host admits the message. */
  captureAdmittedReveal?: () => () => void
  runtime: 'local' | 'remote'
  /** The agent backing this structured session (e.g. antigravity, claude, codex, grok, dsh). */
  agent?: string
  /** The session behind this composer; a real user send relinquishes orchestration ownership. */
  sessionId: string
  /** Provider-native conversation/session id (e.g. Antigravity brain UUID). */
  providerSessionId?: string
  /** Provider transcript file path when reported by the host. */
  transcriptPath?: string
  /** Active model display label for the session. */
  modelLabel?: string
  attachmentStagingScope?: string
  /** Owning runtime for that report; null is the local runtime. */
  runtimeEnvironmentId: string | null
  /** Whether the hosting pane is currently visible; hidden panes defer background prewarm. */
  isVisible?: boolean
  /** Set false when an outer container owns prewarm (e.g. BotGroupChat) to prevent double prewarm. */
  prewarmEnabled?: boolean
  /** Current send options snapshot for signature-matched prewarm before the user presses Enter. */
  readPrewarmOptions?: () => Readonly<Record<string, string>> | undefined
  /** The host has not confirmed this chat: session uploads wait for publication. */
  sessionPending?: boolean
  sessionPendingNotice?: string
}
