import { readFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'
import {
  NotificationPolicyRustUnavailableError,
  rustParseMacosFocusAssertions
} from './rust-notification-policy-client'

// Why: macOS has no public API for Focus state; the Focus daemon writes live assertions here.
export function defaultMacosFocusAssertionsPath(): string {
  return join(homedir(), 'Library', 'DoNotDisturb', 'DB', 'Assertions.json')
}

/** True when a Focus/Do Not Disturb assertion is live. Fails open on unreadable store; propagates Rust bridge errors. */
export async function isMacosFocusActive(
  assertionsPath: string = defaultMacosFocusAssertionsPath(),
  platform: NodeJS.Platform = process.platform
): Promise<boolean> {
  if (platform !== 'darwin') {
    return false
  }
  let raw: string
  try {
    raw = await readFile(assertionsPath, 'utf8')
  } catch {
    return false
  }
  try {
    return rustParseMacosFocusAssertions(raw)
  } catch (error) {
    if (error instanceof NotificationPolicyRustUnavailableError) {
      throw error
    }
    return false
  }
}
