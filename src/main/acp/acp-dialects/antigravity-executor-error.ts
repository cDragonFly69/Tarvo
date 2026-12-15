import type { AcpTurnEnding } from './acp-dialect'

// agy's line for a Google API error it couldn't run a turn past, e.g. "<warning sign> agent executor error:
// generating and executing: Error 400, Message: API key not valid. ..., Status: INVALID_ARGUMENT,
// Details: [map[...]]". The message is Google's own sentence; the status and details are for support.
// The bundle must stay ASCII, so the warning sign is escaped.
const MAX_PARSED_LENGTH = 16_384
// Google names a refused key in its ErrorInfo reason (API_KEY_INVALID, API_KEY_EXPIRED, ...).
const KEY_REASON = /\breason:API_KEY_[A-Z_]+/
const EXECUTOR_API_ERROR =
  /^(\u26a0 agent executor error: [^\n]*?Error (\d{3}), Message: ([^\n]*?)), Status: ([A-Z_]+)(?:, Details: ([^\n]*))?$/
// Error 0 with an empty Status is a Chromium/transport-level failure before Google returns HTTP.
const EXECUTOR_TRANSPORT_ERROR =
  /^(\u26a0 agent executor error: [^\n]*?Error 0, Message: ([^\n]*?)), Status: ([A-Z_]*)(?:, Details: ([^\n]*))?$/
const TRANSIENT_TRANSPORT_ERROR =
  /\b(?:net::ERR_(?:CONNECTION_CLOSED|CONNECTION_RESET|CONNECTION_ABORTED|TIMED_OUT|CONNECTION_TIMED_OUT|SOCKET_NOT_CONNECTED|HTTP2_PROTOCOL_ERROR|HTTP2_PING_FAILED|NETWORK_CHANGED|EMPTY_RESPONSE)|ECONNRESET|ETIMEDOUT|EPIPE|socket hang up|unexpected EOF|connection reset by peer|broken pipe)\b/i

/** agy's executor-error line for a Google API or transport error as a readable sentence first,
 *  then the whole line broken at Status and Details under Details. Other notices keep their words. */
export function antigravityExecutorErrorWords(
  notice: string
): Pick<AcpTurnEnding, 'failureDetail' | 'failureFrame' | 'transientRetryCause'> | undefined {
  // The lazy groups backtrack on a long line; agy's own lines are far shorter, and a longer one
  // keeps its raw words.
  if (notice.length > MAX_PARSED_LENGTH) {
    return undefined
  }
  const match = EXECUTOR_API_ERROR.exec(notice)
  if (match) {
    const [, lead, code, rawMessage, status, details] = match
    const message = rawMessage.trim()
    const keyRejected = details !== undefined && KEY_REASON.test(details)
    const failureDetail = !message
      ? `Google returned error ${code} (${status}).`
      : keyRejected
        ? `Google rejected the API key: ${message}`
        : `Google returned an error: ${message}`
    return {
      failureDetail,
      failureFrame: [
        lead,
        `Status: ${status}`,
        ...(details === undefined ? [] : [`Details: ${details}`])
      ].join('\n')
    }
  }
  const transportMatch = EXECUTOR_TRANSPORT_ERROR.exec(notice)
  if (!transportMatch) {
    return undefined
  }
  const [, lead, rawMessage, status, details] = transportMatch
  const message = rawMessage.trim()
  const transient = TRANSIENT_TRANSPORT_ERROR.test(message)
  const failureDetail = !message
    ? 'Connection to Google failed (Error 0). Check your network or proxy settings.'
    : transient
      ? `Connection to Google was interrupted (${message}). Check your network or proxy and try again.`
      : `Connection to Google failed (${message}). Check your network or proxy settings.`
  return {
    failureDetail,
    failureFrame: [
      lead,
      `Status: ${status}`,
      ...(details === undefined ? [] : [`Details: ${details}`])
    ].join('\n'),
    ...(transient
      ? { transientRetryCause: `Connection to Google was interrupted (${message}).` }
      : {})
  }
}
