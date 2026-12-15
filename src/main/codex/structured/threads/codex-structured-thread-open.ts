import '../../../native-chat/agent-session-wire/providers/structured-agent-session-adapter'
import { AgentSessionAcquisitionRefusal } from '../../../native-chat/agent-session-wire/providers/structured-agent-session-adapter-errors'
import {
  providerDiagnostic,
  withProviderDiagnostic
} from '../../../../shared/agent-session/failures/agent-session-failure'
import { throwIfSignalAborted } from '../../../../shared/concurrency/abort-signal-reason'
import { isCodexAppServerRequestError } from '../../app-server/codex-app-server-request-error'
import type { CodexAppServerConnection } from '../../app-server/codex-app-server-connection-types'
import type { CodexStructuredPermissionPolicy } from '../../../../shared/agent-launch/permissions/codex-permission-policy'
import { readCodexThreadId } from '../../app-server/codex-structured-thread-facts'
import { readRecord } from '../../app-server/codex-item-field-readers'
import { codexConfiguredThreadProvider } from './codex-configured-thread-provider'
import { reportedCodexPermissionMode } from './codex-reported-permission-mode'
export { reportedCodexPermissionMode } from './codex-reported-permission-mode'
import {
  codexForkProviderConfigurationMissing,
  codexResumeProviderConfigurationMissing,
  isCodexArchivedThreadError,
  isCodexNoRolloutError
} from './codex-resume-provider-configuration-missing'
import {
  readCodexSandboxPolicy,
  type CodexSandboxPolicy
} from '../launch/codex-structured-sandbox-policy'

export type CodexOpenedThread = {
  modelProvider?: string
  threadId: string
  reportedPermissionMode?: string | null
  supersededThreadId?: string
  forkedFromThreadId?: string
  thread?: Record<string, unknown>
  historyMode?: 'legacy' | 'paginated'
  model?: string
  effort?: string | null
  /** Present, including null, only when this app-server reports the effective tier. */
  serviceTier?: string | null
  sandbox?: CodexSandboxPolicy
}

function nonEmptyString(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value : null
}

/** Set keys merge after Codex's inheritance filter, preserving Tavro identity under inherit = core. */
function shellEnvironmentSetConfig(
  env: Record<string, string> | undefined
): Record<string, string> {
  return Object.fromEntries(
    Object.entries(env ?? {}).map(([key, value]) => [`shell_environment_policy.set.${key}`, value])
  )
}

export async function openCodexThread(
  connection: Pick<CodexAppServerConnection, 'request'>,
  launch: {
    cwd: string
    resumeThreadId: string | null
    supersedeIfUnsaved?: boolean
    permissionPolicy?: CodexStructuredPermissionPolicy
    /** Avoid a duplicate base prompt caused by switching models on the first turn. */
    model?: string
    modelProvider?: string
    httpProvider?: string
    effort?: string
    threadConfig?: Record<string, unknown>
    commandEnv?: Record<string, string>
    developerInstructions?: string
    ephemeral?: boolean
  },
  /** null: no deadline; the start that opens the thread bounds it (`signal`). */
  timeoutMs: number | null | undefined,
  signal?: AbortSignal
): Promise<CodexOpenedThread> {
  const resumeThreadId = launch.resumeThreadId
  let modelProvider = launch.modelProvider
  if (launch.httpProvider && modelProvider === 'openai') {
    modelProvider = launch.httpProvider
  }
  const config = {
    ...launch.threadConfig,
    ...shellEnvironmentSetConfig(launch.commandEnv),
    ...(launch.effort ? { model_reasoning_effort: launch.effort } : {})
  }
  const threadSettings = {
    cwd: launch.cwd,
    ...launch.permissionPolicy,
    ...(Object.keys(config).length > 0 ? { config } : {})
  }
  const startThread = async (): Promise<unknown> => {
    throwIfSignalAborted(signal)
    if (launch.httpProvider && !modelProvider) {
      modelProvider = await codexConfiguredThreadProvider(
        connection,
        launch.cwd,
        launch.httpProvider,
        timeoutMs
      )
    }
    throwIfSignalAborted(signal)
    return connection.request(
      'thread/start',
      {
        ...threadSettings,
        // Ephemeral internal runs never persist rollouts to ~/.codex/sessions/.
        // Codex shows a server's form in Full Access only on a user thread.
        ...(launch.ephemeral ? { ephemeral: true } : { threadSource: 'user' }),
        ...(launch.model ? { model: launch.model } : {}),
        ...(modelProvider ? { modelProvider } : {}),
        // A resumed thread keeps the instructions it started with; Codex ignores new ones.
        ...(launch.developerInstructions
          ? { developerInstructions: launch.developerInstructions }
          : {})
      },
      { timeoutMs }
    )
  }
  let supersededThreadId: string | undefined
  let forkedFromThreadId: string | undefined
  let opened: unknown
  const forkThread = async (): Promise<unknown> => {
    throwIfSignalAborted(signal)
    const result = await connection.request(
      'thread/fork',
      {
        threadId: resumeThreadId,
        ...threadSettings,
        ...(launch.ephemeral ? { ephemeral: true } : { threadSource: 'user' }),
        excludeTurns: true,
        modelProvider,
        ...(launch.model ? { model: launch.model } : {})
      },
      { timeoutMs }
    )
    forkedFromThreadId = resumeThreadId ?? undefined
    return result
  }
  if (!resumeThreadId) {
    opened = await startThread()
  } else {
    // Some CLI versions keep a saved provider ID despite an explicit resume override.
    const resumeParams = {
      threadId: resumeThreadId,
      ...threadSettings,
      ...(modelProvider
        ? {
            modelProvider,
            ...(launch.model ? { model: launch.model } : {})
          }
        : {})
    }
    const resume = (): Promise<unknown> => {
      throwIfSignalAborted(signal)
      return connection
        .request('thread/resume', { ...resumeParams, excludeTurns: true }, { timeoutMs })
        .catch(async (error: unknown) => {
          if (
            modelProvider &&
            isCodexAppServerRequestError(error) &&
            error.code === -32600 &&
            /Cannot change this thread's model provider from `[^`]+` to `([^`]+)` on resume\./.exec(
              error.message
            )?.[1] === modelProvider
          ) {
            return forkThread()
          }
          if (codexResumeProviderConfigurationMissing(error)) {
            if (!modelProvider && launch.httpProvider) {
              modelProvider = await codexConfiguredThreadProvider(
                connection,
                launch.cwd,
                launch.httpProvider,
                timeoutMs
              )
            }
            if (modelProvider) {
              return forkThread().catch(async (forkError: unknown) => {
                if (!codexForkProviderConfigurationMissing(forkError)) {
                  throw forkError
                }
                // Codex refuses to fork a rollout whose recorded provider was removed; start fresh on the newly selected provider.
                supersededThreadId = resumeThreadId ?? undefined
                return startThread()
              })
            }
            throw withProviderDiagnostic(
              error,
              providerDiagnostic(error.providerDiagnostic?.text ?? error.message, 'person')
            )
          }
          throw error
        })
    }
    // An archived thread was saved, so it is never replaced by a new one.
    let archived = false
    try {
      opened = await resume().catch(async (error: unknown) => {
        if (!isCodexArchivedThreadError(error, resumeThreadId)) {
          throw error
        }
        archived = true
        throwIfSignalAborted(signal)
        await connection
          .request('thread/unarchive', { threadId: resumeThreadId }, { timeoutMs })
          .catch((unarchiveError: unknown) => {
            // Something else already unarchived it; the retry below reopens it.
            if (
              !isCodexAppServerRequestError(unarchiveError) ||
              !/\bno archived rollout found for thread id\b/i.test(unarchiveError.message)
            ) {
              throw Object.assign(error, { cause: unarchiveError })
            }
          })
        return resume()
      })
    } catch (error) {
      throwIfSignalAborted(signal)
      if (
        isCodexAppServerRequestError(error) &&
        error.method === 'thread/resume' &&
        error.code === -32600 &&
        /\bthread\s+(\S+)\s+already has an active writer\b/i.exec(error.message)?.[1] ===
          resumeThreadId
      ) {
        throw withProviderDiagnostic(
          Object.assign(
            new AgentSessionAcquisitionRefusal(error.message, 'conversationOpenElsewhere'),
            { cause: error }
          ),
          providerDiagnostic(error.providerDiagnostic?.text ?? error.message, 'log')
        )
      }
      if (!isCodexNoRolloutError(error, resumeThreadId)) {
        throw error
      }
      if ((!launch.supersedeIfUnsaved && !launch.ephemeral) || archived) {
        throw withProviderDiagnostic(
          Object.assign(
            new AgentSessionAcquisitionRefusal(error.message, 'savedConversationMissing'),
            { cause: error }
          ),
          providerDiagnostic(error.providerDiagnostic?.text ?? error.message, 'log')
        )
      }
      supersededThreadId = resumeThreadId
      opened = await startThread()
    }
  }
  // A saved OpenAI thread keeps its history through the existing provider continuation.
  if (launch.httpProvider && !modelProvider && readRecord(opened).modelProvider === 'openai') {
    modelProvider = launch.httpProvider
  }
  if (
    resumeThreadId &&
    !supersededThreadId &&
    !forkedFromThreadId &&
    modelProvider &&
    readRecord(opened).modelProvider !== modelProvider
  ) {
    throwIfSignalAborted(signal)
    await connection.request('thread/unsubscribe', { threadId: resumeThreadId }, { timeoutMs })
    opened = await forkThread()
  }
  const threadId = readCodexThreadId(opened)
  if (!threadId) {
    throw new Error('codex app-server did not name the thread it opened')
  }
  if (
    supersededThreadId === undefined &&
    forkedFromThreadId === undefined &&
    resumeThreadId &&
    threadId !== resumeThreadId
  ) {
    throw new Error(`codex app-server resumed ${threadId} instead of ${resumeThreadId}`)
  }
  if (forkedFromThreadId === threadId) {
    throw new Error('Codex did not create a continuation for the selected provider.')
  }
  const result = readRecord(opened)
  if (modelProvider && result.modelProvider !== modelProvider) {
    throw new Error('Codex did not apply the selected API provider. No message was sent.')
  }
  const thread = readRecord(result.thread)
  const appliedProvider = nonEmptyString(result.modelProvider)
  const model = nonEmptyString(result.model)
  const effort = nonEmptyString(result.reasoningEffort)
  const serviceTierKnown = Object.hasOwn(result, 'serviceTier')
  const serviceTier = nonEmptyString(result.serviceTier)
  const sandbox = readCodexSandboxPolicy(result.sandbox)
  return {
    threadId,
    ...(appliedProvider ? { modelProvider: appliedProvider } : {}),
    reportedPermissionMode: reportedCodexPermissionMode(result),
    ...(supersededThreadId === undefined ? {} : { supersededThreadId }),
    ...(forkedFromThreadId === undefined ? {} : { forkedFromThreadId }),
    thread,
    ...(thread.historyMode === 'legacy' || thread.historyMode === 'paginated'
      ? { historyMode: thread.historyMode }
      : {}),
    ...(model ? { model } : {}),
    ...(effort || result.reasoningEffort === null ? { effort } : {}),
    ...(sandbox ? { sandbox } : {}),
    ...(serviceTierKnown ? { serviceTier } : {})
  }
}
