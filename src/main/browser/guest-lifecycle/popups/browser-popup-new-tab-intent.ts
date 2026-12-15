import type { ObservedBrowserGuestGesture } from '../input/browser-guest-input-gesture'
import { rustEvaluatePopupIntent } from '../../rust-browser-policy-client'

export type NewBrowserTabPopupRequest = {
  url: string
  frameName: string
  disposition: string
  postBody?: Electron.PostBody | null
}

// Keep named and OAuth popups attached to their opener; tab conversion returns null to the page.
export function isNewBrowserTabPopupIntent(details: NewBrowserTabPopupRequest): boolean {
  return rustEvaluatePopupIntent({
    url: details.url,
    frameName: details.frameName,
    disposition: details.disposition,
    hasPostBody: Boolean(details.postBody)
  }).isNewTabIntent
}

// A link and a featureless `window.open(url, '_blank')` arrive alike; only the created child's opener tells them apart.
// A paired viewer can't see this desktop's child windows, so its opens stay tabs, as do unclicked opens, background tabs (no child) and file links.
export function waitsForPopupOpener(
  details: NewBrowserTabPopupRequest,
  observed: ObservedBrowserGuestGesture | null
): boolean {
  return rustEvaluatePopupIntent({
    url: details.url,
    frameName: details.frameName,
    disposition: details.disposition,
    hasPostBody: Boolean(details.postBody),
    fromThisDesktop: observed?.fromThisDesktop === true
  }).waitsForOpener
}

// Reopening by URL drops the opener and POST body.
export function isBrowserTabPopupRequest(details: {
  frameName: string
  disposition: string
  postBody?: Electron.PostBody | null
}): boolean {
  return rustEvaluatePopupIntent({
    url: 'https://example.invalid/',
    frameName: details.frameName,
    disposition: details.disposition,
    hasPostBody: Boolean(details.postBody)
  }).isTabRequest
}

export function isBlankBrowserPopupUrl(rawUrl: string): boolean {
  return rustEvaluatePopupIntent({
    url: rawUrl,
    frameName: '',
    disposition: 'foreground-tab'
  }).isBlank
}

export function normalizeBrowserPopupUrl(rawUrl: unknown): string | null {
  if (typeof rawUrl !== 'string') {
    return null
  }
  return rustEvaluatePopupIntent({
    url: rawUrl,
    frameName: '',
    disposition: 'foreground-tab'
  }).normalizedUrl
}
