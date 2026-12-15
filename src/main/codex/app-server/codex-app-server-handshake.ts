import type { CodexAppServerConnection } from './codex-app-server-connection-types'
import {
  diagnoseCodexStartupFailureViaRust,
  isCodexRustStartupUnavailableError,
  planCodexStartupViaRust
} from './rust-codex-startup-client'
import {
  CodexAppServerTimeoutError,
  isCodexAppServerRequestError
} from './codex-app-server-request-error'

// Matches tavro-runtime::codex_startup::default_initialize_params so codex app-server emits official client headers.
export const CODEX_OFFICIAL_CLIENT_INFO = {
  name: 'codex_cli_rs',
  title: 'Codex',
  version: '0.0.0'
} as const

/** The caller owns the bound; null leaves cancellation to its startup signal. */
export async function initializeCodexAppServerConnection(
  connection: CodexAppServerConnection,
  timeoutMs: number | null
): Promise<void> {
  const plan = await planCodexStartupViaRust({
    callerTimeoutMs: timeoutMs,
    isColdStart: true,
    phase: 'initialize'
  })
  const startedAt = Date.now()
  const budgetMs = plan.effectiveTimeoutMs ?? plan.recommendedTimeoutMs
  const slowTimer =
    plan.slowWarningThresholdMs > 0
      ? setTimeout(() => {
          void diagnoseCodexStartupFailureViaRust({
            phase: 'initialize',
            elapsedMs: Date.now() - startedAt,
            budgetMs,
            processAlive: !connection.closed
          })
            .then((diag) => {
              console.warn(`[codex-startup] ${diag.summary}`)
            })
            .catch(() => {
              /* diagnostic logging must not interfere with active handshake */
            })
        }, plan.slowWarningThresholdMs)
      : undefined
  slowTimer?.unref?.()
  try {
    await connection.request('initialize', plan.initializeParams, {
      timeoutMs: plan.effectiveTimeoutMs
    })
    connection.notify('initialized')
  } catch (error) {
    if (!isCodexRustStartupUnavailableError(error)) {
      await diagnoseCodexStartupFailureViaRust({
        phase: 'initialize',
        elapsedMs: Date.now() - startedAt,
        budgetMs,
        processAlive: !connection.closed,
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
          /* preserve original handshake error */
        })
    }
    throw error
  } finally {
    clearTimeout(slowTimer)
  }
}
