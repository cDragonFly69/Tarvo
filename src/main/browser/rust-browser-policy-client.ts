import { callRustInprocess } from '../rust-runtime/rust-inprocess-module'
import { errorMessage } from '../../shared/errors/error-message'
import type { BrowserSitePermission } from '../../shared/browser/site-settings/browser-site-permission'
import type { BrowserSnapshotOptions } from '../../shared/rpc-contract/browser/browser-observation-params'

export type GuestNavigationDecision = {
  action: 'allow' | 'deny' | 'external_app'
  normalizedUrl?: string
  reason?: string
}

export type PopupIntentDecision = {
  isTabRequest: boolean
  isBlank: boolean
  isOauth: boolean
  isNewTabIntent: boolean
  waitsForOpener: boolean
  normalizedUrl: string | null
}

export type SessionPermissionEvaluation = {
  autoGranted: boolean
  sitePermissions: BrowserSitePermission[] | null
}

export type BudgetedPageChangeResult = {
  kind: 'unchanged' | 'lines'
  lines?: string[]
  removedLines: number
  full: boolean
  truncated: boolean
}

export type TextArgumentBudgetResult = {
  allowed: boolean
  byteLength: number
  maxBytes: number
}

export class BrowserPolicyRustUnavailableError extends Error {
  readonly code = 'BROWSER_POLICY_RUST_UNAVAILABLE'

  constructor(detail: string) {
    super(`tavro-rust desktop-browser-policy failed: ${detail}`)
    this.name = 'BrowserPolicyRustUnavailableError'
  }
}

type BrowserPolicyResponse = {
  ok: boolean
  result?: unknown
  error?: string
}

function invokeBrowserPolicySync(payload: Record<string, unknown>): unknown {
  let parsed: BrowserPolicyResponse
  try {
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: Rust desktop-browser-policy emits BrowserPolicyResponse JSON.
    parsed = JSON.parse(
      callRustInprocess('desktop-browser-policy', `${JSON.stringify(payload)}\n`)
    ) as BrowserPolicyResponse
  } catch (error) {
    throw new BrowserPolicyRustUnavailableError(errorMessage(error))
  }

  if (!parsed.ok) {
    throw new BrowserPolicyRustUnavailableError(parsed.error ?? 'unknown Rust error')
  }
  return parsed.result
}

export function rustNormalizeBrowserNavigationUrl(url: string): string | null {
  const res = invokeBrowserPolicySync({ op: 'normalize_navigation_url', url })
  return typeof res === 'string' ? res : null
}

export function rustEvaluateGuestNavigation(
  url: string,
  currentUrl?: string | null
): GuestNavigationDecision {
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: Rust evaluate_guest_navigation returns GuestNavigationDecision.
  return invokeBrowserPolicySync({
    op: 'evaluate_guest_navigation',
    url,
    currentUrl: currentUrl ?? null
  }) as GuestNavigationDecision
}

export function rustToExternalAppUrl(url: string | undefined): string | null {
  const res = invokeBrowserPolicySync({ op: 'to_external_app_url', url: url ?? null })
  return typeof res === 'string' ? res : null
}

export function rustEvaluatePopupIntent(input: {
  url: string
  frameName: string
  disposition: string
  hasPostBody?: boolean
  fromThisDesktop?: boolean
}): PopupIntentDecision {
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: Rust evaluate_popup_intent returns PopupIntentDecision.
  return invokeBrowserPolicySync({
    op: 'evaluate_popup_intent',
    url: input.url,
    frameName: input.frameName,
    disposition: input.disposition,
    hasPostBody: Boolean(input.hasPostBody),
    fromThisDesktop: Boolean(input.fromThisDesktop)
  }) as PopupIntentDecision
}

export function rustEvaluateSessionPermission(
  permission: string,
  mediaTypes?: readonly string[]
): SessionPermissionEvaluation {
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: Rust evaluate_session_permission returns SessionPermissionEvaluation.
  return invokeBrowserPolicySync({
    op: 'evaluate_session_permission',
    permission,
    mediaTypes: mediaTypes ? [...mediaTypes] : null
  }) as SessionPermissionEvaluation
}

export function rustNormalizeCookieDomain(domain: string): string | null {
  const res = invokeBrowserPolicySync({ op: 'normalize_cookie_domain', domain })
  return typeof res === 'string' ? res : null
}

export function rustCookieDomainInImportedScope(
  importedDomains: readonly string[],
  candidateDomain: string,
  hostOnly: boolean
): boolean {
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: Rust cookie_domain_in_imported_scope returns { inScope: boolean }.
  const res = invokeBrowserPolicySync({
    op: 'cookie_domain_in_imported_scope',
    importedDomains: [...importedDomains],
    candidateDomain,
    hostOnly
  }) as { inScope: boolean }
  return Boolean(res.inScope)
}

export function rustReadPageChange(reply: unknown): BudgetedPageChangeResult | null {
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: Rust read_page_change returns BudgetedPageChangeResult | null.
  return (invokeBrowserPolicySync({ op: 'read_page_change', reply }) ??
    null) as BudgetedPageChangeResult | null
}

export function rustBuildSnapshotArgs(options: BrowserSnapshotOptions): string[] {
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: Rust build_snapshot_args returns { args: string[] }.
  const res = invokeBrowserPolicySync({
    op: 'build_snapshot_args',
    options: {
      interactive: Boolean(options.interactive),
      compact: Boolean(options.compact),
      depth: options.depth ?? null,
      selector: options.selector ?? null,
      urls: Boolean(options.urls),
      delta: Boolean(options.delta),
      full: Boolean(options.full)
    }
  }) as { args: string[] }
  return res.args
}

export function rustCheckTextArgumentBudget(text: string): TextArgumentBudgetResult {
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: Rust check_text_argument_budget returns TextArgumentBudgetResult.
  return invokeBrowserPolicySync({
    op: 'check_text_argument_budget',
    text
  }) as TextArgumentBudgetResult
}
