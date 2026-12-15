const STARTUP_STDOUT_MAX_BYTES = 8192

/** Parse NDJSON readiness lines from a daemon child's stdout with bounded retention. */
export function attachDaemonReadyStdout(
  stream: NodeJS.ReadableStream | null | undefined,
  onMessage: (message: unknown) => void
): () => void {
  if (!stream) {
    return () => {}
  }
  let buffered = ''
  let active = true
  const onData = (chunk: Buffer | string): void => {
    if (!active) {
      return
    }
    buffered += typeof chunk === 'string' ? chunk : chunk.toString('utf8')
    if (Buffer.byteLength(buffered, 'utf8') > STARTUP_STDOUT_MAX_BYTES) {
      buffered = buffered.slice(-STARTUP_STDOUT_MAX_BYTES)
    }
    let newlineIndex = buffered.indexOf('\n')
    while (newlineIndex !== -1) {
      const line = buffered.slice(0, newlineIndex).trim()
      buffered = buffered.slice(newlineIndex + 1)
      if (line) {
        try {
          onMessage(JSON.parse(line))
        } catch {
          // Ignore non-protocol stdout lines while waiting for readiness.
        }
      }
      newlineIndex = buffered.indexOf('\n')
    }
  }
  stream.on('data', onData)
  return () => {
    active = false
    stream.off('data', onData)
    const destroyable = stream as { destroy?: () => void }
    destroyable.destroy?.()
  }
}
