/** Resolve when the active ACP turn finishes, or at once when idle or aborted. */
export function waitForAcpTurnIdle(
  active: boolean,
  waiters: Set<() => void>,
  signal?: AbortSignal
): Promise<void> {
  if (!active || signal?.aborted) {
    return Promise.resolve()
  }
  return new Promise((resolve) => {
    const wake = (): void => {
      waiters.delete(wake)
      signal?.removeEventListener('abort', wake)
      resolve()
    }
    waiters.add(wake)
    signal?.addEventListener('abort', wake, { once: true })
  })
}
