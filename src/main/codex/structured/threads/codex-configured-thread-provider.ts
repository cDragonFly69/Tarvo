import type { CodexAppServerConnection } from '../../app-server/codex-app-server-connection-types'
import {
  CodexAppServerTimeoutError,
  isCodexAppServerRequestError
} from '../../app-server/codex-app-server-request-error'
import {
  diagnoseCodexStartupFailureViaRust,
  isCodexRustStartupUnavailableError,
  parseCodexConfigReadViaRust,
  planCodexStartupViaRust
} from '../../app-server/rust-codex-startup-client'

export async function codexConfiguredThreadProvider(
  connection: Pick<CodexAppServerConnection, 'request'> & { closed?: boolean },
  cwd: string,
  httpProvider: string,
  timeoutMs: number | null | undefined
): Promise<string> {
  const plan = await planCodexStartupViaRust({
    callerTimeoutMs: timeoutMs ?? null,
    isColdStart: true,
    phase: 'config_read'
  })
  const startedAt = Date.now()
  const budgetMs = plan.effectiveTimeoutMs ?? plan.recommendedTimeoutMs
  const slowTimer =
    plan.slowWarningThresholdMs > 0
      ? setTimeout(() => {
          void diagnoseCodexStartupFailureViaRust({
            phase: 'config_read',
            elapsedMs: Date.now() - startedAt,
            budgetMs,
            processAlive: connection.closed !== true
          })
            .then((diag) => {
              console.warn(`[codex-startup] ${diag.summary}`)
            })
            .catch(() => {
              /* diagnostic warning must not interrupt active config/read */
            })
        }, plan.slowWarningThresholdMs)
      : undefined
  slowTimer?.unref?.()

  let rawResponse: unknown
  try {
    rawResponse = await connection.request(
      'config/read',
      { cwd },
      { timeoutMs: plan.effectiveTimeoutMs }
    )
  } catch (error) {
    if (!isCodexRustStartupUnavailableError(error)) {
      await diagnoseCodexStartupFailureViaRust({
        phase: 'config_read',
        elapsedMs: Date.now() - startedAt,
        budgetMs,
        processAlive: connection.closed !== true,
        ...(isCodexAppServerRequestError(error)
          ? { rpcErrorCode: error.code, rpcErrorMessage: error.message }
          : !(error instanceof CodexAppServerTimeoutError)
            ? { rpcErrorMessage: error instanceof Error ? error.message : String(error) }
            : {})
      })
        .then((diag) => {
          console.warn(`[codex-startup] ${diag.summary}`)
        })
        .catch(() => {
          /* preserve original request error */
        })
    }
    throw error
  } finally {
    clearTimeout(slowTimer)
  }

  const parsed = await parseCodexConfigReadViaRust(rawResponse, httpProvider)
  return parsed.resolvedProvider
}
