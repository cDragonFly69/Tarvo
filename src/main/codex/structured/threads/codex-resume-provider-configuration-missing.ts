import {
  isCodexAppServerRequestError,
  type CodexAppServerRequestError
} from '../../app-server/codex-app-server-request-error'

const MISSING_PROVIDER_PATTERN =
  /(?:^|:\s+)This chat uses model provider [\u201C"]([^\u201D"]+)[\u201D"], which is no longer configured\./u

function matchesMissingProvider(error: CodexAppServerRequestError): boolean {
  const detail = error.providerDiagnostic?.text
  return (
    (detail !== undefined && MISSING_PROVIDER_PATTERN.test(detail)) ||
    MISSING_PROVIDER_PATTERN.test(error.message)
  )
}

export function codexResumeProviderConfigurationMissing(
  error: unknown
): error is CodexAppServerRequestError {
  return (
    isCodexAppServerRequestError(error) &&
    error.method === 'thread/resume' &&
    matchesMissingProvider(error)
  )
}

export function codexForkProviderConfigurationMissing(
  error: unknown
): error is CodexAppServerRequestError {
  return (
    isCodexAppServerRequestError(error) &&
    error.method === 'thread/fork' &&
    matchesMissingProvider(error)
  )
}

/** Only this thread-specific resume error proves no rollout; archived resumes report "is archived". */
export function isCodexNoRolloutError(
  error: unknown,
  threadId: string
): error is CodexAppServerRequestError {
  return (
    isCodexAppServerRequestError(error) &&
    error.method === 'thread/resume' &&
    error.code === -32600 &&
    error.message.endsWith(`no rollout found for thread id ${threadId}`)
  )
}

/** Codex refuses to resume an archived thread until it is unarchived; it is the same conversation. */
export function isCodexArchivedThreadError(
  error: unknown,
  threadId: string
): error is CodexAppServerRequestError {
  return (
    isCodexAppServerRequestError(error) &&
    error.method === 'thread/resume' &&
    error.code === -32600 &&
    /\b(?:session|thread)\s+(\S+)\s+is archived\b/i.exec(error.message)?.[1] === threadId
  )
}
