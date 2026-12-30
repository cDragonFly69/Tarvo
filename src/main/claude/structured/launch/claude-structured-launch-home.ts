import { join } from 'node:path'
import type { ClaudeProfileRouter } from '../../../claude-accounts/profiles/routing/claude-profile-router'
import { AgentSessionPreSpawnError } from '../../../native-chat/agent-session-wire/providers/structured-agent-session-adapter-errors'
import { resolveSessionFilePath } from '../../../native-chat/session-file-resolver'
import { prepareClaudeLaunchAccount, type ClaudeLaunchHomes } from './claude-launch-account'
import type { Options } from '@anthropic-ai/claude-agent-sdk'
import type { AgentSessionRewindFork } from '../../../../shared/agent-session/lifecycle/rewind/agent-session-rewind'
import type { AgentSessionRecord } from '../../../../shared/agent-session/lifecycle/agent-session-record'
import {
  agentSessionAccountHomePath,
  requireLegacyAgentSessionAccountHome,
  type AgentSessionAccountHome
} from '../../../../shared/agent-session/lifecycle/accounts/agent-session-account-home'

export type ClaudeLaunchAccountDeps = {
  prepareLaunchAccountHome?: (
    record: AgentSessionRecord,
    directory: string
  ) => Promise<AgentSessionAccountHome | null>
  /** The prepared account a chat stays on while another is selected; null follows the selection. */
  prepareOwnAccountHome?: (record: AgentSessionRecord) => Promise<AgentSessionAccountHome | null>
}

export async function claudeLaunchAccountHomes(
  record: AgentSessionRecord,
  deps: ClaudeLaunchAccountDeps,
  directory: () => Promise<string>
): Promise<ClaudeLaunchHomes> {
  const selected =
    record.ccSwitch?.source === 'official'
      ? await deps.prepareLaunchAccountHome?.(record, await directory())
      : null
  const own = record.ccSwitch ? null : await deps.prepareOwnAccountHome?.(record)
  return {
    accountHome: requireLegacyAgentSessionAccountHome(selected ?? record.accountHome),
    ownHome: agentSessionAccountHomePath(own ?? null)
  }
}

/** Until Claude writes the rewind's session, each launch forks it from the kept conversation. */
export function claudeRewindForkOptions(
  fork: AgentSessionRewindFork
): Pick<Options, 'resume' | 'resumeSessionAt' | 'forkSession'> {
  return fork.throughEntryId
    ? { resume: fork.sourceSessionId, resumeSessionAt: fork.throughEntryId, forkSession: true }
    : {}
}

/** Follow the current account selection and pin its environment for this launch. */
export async function resolveClaudeStructuredLaunchHome(
  router: ClaudeProfileRouter | undefined,
  env: Record<string, string>,
  recordHome: string
): Promise<string> {
  return (
    await prepareClaudeLaunchAccount(router, env, {
      accountHome: { variable: 'CLAUDE_CONFIG_DIR', path: recordHome },
      ownHome: null
    })
  ).home
}

async function claudeTranscriptExists(input: {
  providerSessionId: string
  claudeConfigDir: string
  cwd?: string
}): Promise<boolean> {
  const path = await resolveSessionFilePath('claude', input.providerSessionId, {
    claudeProjectsDir: join(input.claudeConfigDir, 'projects'),
    cwd: input.cwd
  })
  return path !== null
}

/** A stored leaf implies resume; refuse known history in another account instead of starting fresh. */
export async function claudeLaunchResumesTranscript(input: {
  router: ClaudeProfileRouter | undefined
  leafUuid: string | null
  providerSessionId: string
  claudeConfigDir: string
  recordHome: string
  /** The launch cwd; Claude keeps its transcript in this folder's project bucket. */
  cwd?: string
  hasTranscript?: typeof claudeTranscriptExists
}): Promise<boolean> {
  const { router, providerSessionId, claudeConfigDir, cwd } = input
  if (!router && input.leafUuid !== null) {
    return true
  }
  const hasTranscript = input.hasTranscript ?? claudeTranscriptExists
  if (await hasTranscript({ providerSessionId, claudeConfigDir, cwd })) {
    return true
  }
  if (input.leafUuid === null) {
    return false
  }
  const otherHomes = router
    ? [input.recordHome, ...router.accountHomes(), router.systemDefaultHome()]
    : []
  for (const home of otherHomes.filter((home) => home !== claudeConfigDir)) {
    if (await hasTranscript({ providerSessionId, claudeConfigDir: home, cwd })) {
      throw new AgentSessionPreSpawnError(
        new Error('claude transcript is not in the selected account'),
        { reason: 'historyInOtherAccount' }
      )
    }
  }
  // A stored leaf still requires resume when its transcript folder is no longer known.
  return true
}
