// Classifies Antigravity download failures as retryable (transport resets) or terminal.

function errorSignalText(error: unknown, depth = 0): string {
  if (depth > 3 || error === null || error === undefined) {
    return ''
  }
  if (typeof error === 'string') {
    return error
  }
  if (typeof error === 'object') {
    const parts = [String(error)]
    if ('name' in error && typeof error.name === 'string') {
      parts.push(error.name)
    }
    if ('message' in error && typeof error.message === 'string') {
      parts.push(error.message)
    }
    if ('code' in error && typeof error.code === 'string') {
      parts.push(error.code)
    }
    if ('cause' in error) {
      parts.push(errorSignalText(error.cause, depth + 1))
    }
    return parts.join(' ')
  }
  return String(error)
}

export function isRetryableDownloadError(error: unknown): boolean {
  if (!(error instanceof Error)) {
    return true
  }
  if (error.name === 'AbortError' || error.name === 'TimeoutError') {
    return true
  }
  const text = errorSignalText(error)
  return /aborted|timeout|timed out|econnreset|etimedout|econnrefused|enotfound|econnaborted|ehostunreach|enetunreach|eai_again|epipe|terminated|other side closed|premature close|socket hang up|unexpected end|unexpected eof|closed before|connection closed|fetch failed|net::err_|socket|network|ended early|truncated|und_err_|err_stream_premature_close/i.test(
    text
  )
}
