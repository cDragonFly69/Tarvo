import type { BrowserSitePermission } from '../../../../shared/browser/site-settings/browser-site-permission'
import { rustEvaluateSessionPermission } from '../../rust-browser-policy-client'

export function isAutoGrantedBrowserSessionPermission(permission: string): boolean {
  return rustEvaluateSessionPermission(permission).autoGranted
}

/** Null means no site prompt applies; an empty device list must not grant media access. */
export function browserSitePermissionsFor(
  permission: string,
  mediaTypes: readonly string[] | undefined
): BrowserSitePermission[] | null {
  return rustEvaluateSessionPermission(permission, mediaTypes).sitePermissions
}
