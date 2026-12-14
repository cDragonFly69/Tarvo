import { createRequire } from 'node:module'
import type * as WindowsNotifications from '@tavro/windows-notifications'
import {
  NotificationPolicyRustUnavailableError,
  rustClassifyWindowsFocusAssist
} from './rust-notification-policy-client'

const requireFromMain = createRequire(__filename)

export function isWindowsFocusAssistActive(): boolean {
  if (process.platform !== 'win32') {
    return false
  }
  let profile: number | null
  try {
    const native: typeof WindowsNotifications = requireFromMain('@tavro/windows-notifications')
    profile = native.getFocusAssistState()
  } catch {
    return false
  }
  if (profile === null) {
    return false
  }
  try {
    return rustClassifyWindowsFocusAssist(profile)
  } catch (error) {
    if (error instanceof NotificationPolicyRustUnavailableError) {
      throw error
    }
    return false
  }
}
