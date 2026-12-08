// Tracks in-flight optimistic Antigravity account switches so an immediate send waits for the
// Keychain write and idle child retirement before issuing the next turn.

let pendingSwitch: Promise<unknown> | null = null

export function trackAntigravityAccountSwitch<T>(operation: Promise<T>): Promise<T> {
  const tracked = operation.finally(() => {
    if (pendingSwitch === tracked) {
      pendingSwitch = null
    }
  })
  pendingSwitch = tracked
  return operation
}

export async function awaitPendingAntigravityAccountSwitch(): Promise<void> {
  const current = pendingSwitch
  if (!current) {
    return
  }
  await current.catch(() => undefined)
}
