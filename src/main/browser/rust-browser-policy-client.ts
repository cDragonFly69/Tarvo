import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { runProcessSync } from '@tavro/process-host'
import { resolveRustRuntimePath, rustRuntimeBinaryName } from '../rust-runtime/rust-runtime-path'
import type { BrowserSitePermission } from '../../shared/browser/site-settings/browser-site-permission'
import type { BrowserSnapshotOptions } from '../../shared/rpc-contract/browser/browser-observation-params'

const BROWSER_POLICY_BRIDGE_TIMEOUT_MS = 5_000
const BROWSER_POLICY_BRIDGE_MAX_OUTPUT_BYTES = 1024 * 1024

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
    super(`tavro-rust desktop-browser-policy is unavailable: ${detail}`)
    this.name = 'BrowserPolicyRustUnavailableError'
  }
}

export function resolveBrowserPolicyRustExecutable(executable?: string): string {
  if (executable) {
    return executable
  }
  try {
    return resolveRustRuntimePath()
  } catch {
    return join(
      process.cwd(),
      'native/tavro-rust/.build',
      `${process.platform}-${process.arch}`,
      rustRuntimeBinaryName()
    )
  }
}

type BrowserPolicyResponse = {
  ok: boolean
  result?: unknown
  error?: string
}

function invokeBrowserPolicySync(payload: Record<string, unknown>, executable?: string): unknown {
  const binaryPath = resolveBrowserPolicyRustExecutable(executable)
  if (!existsSync(binaryPath)) {
    throw new BrowserPolicyRustUnavailableError(`binary not found at ${binaryPath}`)
  }

  let result
  try {
    result = runProcessSync({
      program: binaryPath,
      args: ['desktop-browser-policy'],
      input: `${JSON.stringify(payload)}\n`,
      timeoutMs: BROWSER_POLICY_BRIDGE_TIMEOUT_MS,
      maxOutputBytes: BROWSER_POLICY_BRIDGE_MAX_OUTPUT_BYTES
    })
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error)
    throw new BrowserPolicyRustUnavailableError(`failed to launch (${binaryPath}): ${detail}`)
  }

  if (result.timedOut) {
    throw new BrowserPolicyRustUnavailableError('process timed out')
  }

  const stdout = result.stdout.trim()
  if (result.code !== 0 || !stdout) {
    const stderr = result.stderr.trim()
    throw new BrowserPolicyRustUnavailableError(
      stderr || `exited with status ${String(result.code)}`
    )
  }

  let parsed: BrowserPolicyResponse
  try {
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: Rust desktop-browser-policy emits BrowserPolicyResponse JSON.
    parsed = JSON.parse(stdout) as BrowserPolicyResponse
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error)
    throw new BrowserPolicyRustUnavailableError(`invalid JSON response: ${detail}`)
  }

  if (!parsed.ok) {
    throw new BrowserPolicyRustUnavailableError(parsed.error ?? 'unknown Rust error')
  }
  return parsed.result
}

export function rustNormalizeBrowserNavigationUrl(url: string, executable?: string): string | null {
  const res = invokeBrowserPolicySync({ op: 'normalize_navigation_url', url }, executable)
  return typeof res === 'string' ? res : null
}

export function rustEvaluateGuestNavigation(
  url: string,
  currentUrl?: string | null,
  executable?: string
): GuestNavigationDecision {
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: Rust evaluate_guest_navigation returns GuestNavigationDecision.
  return invokeBrowserPolicySync(
    { op: 'evaluate_guest_navigation', url, currentUrl: currentUrl ?? null },
    executable
  ) as GuestNavigationDecision
}

export function rustToExternalAppUrl(url: string | undefined, executable?: string): string | null {
  const res = invokeBrowserPolicySync({ op: 'to_external_app_url', url: url ?? null }, executable)
  return typeof res === 'string' ? res : null
}

export function rustEvaluatePopupIntent(
  input: {
    url: string
    frameName: string
    disposition: string
    hasPostBody?: boolean
    fromThisDesktop?: boolean
  },
  executable?: string
): PopupIntentDecision {
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: Rust evaluate_popup_intent returns PopupIntentDecision.
  return invokeBrowserPolicySync(
    {
      op: 'evaluate_popup_intent',
      url: input.url,
      frameName: input.frameName,
      disposition: input.disposition,
      hasPostBody: Boolean(input.hasPostBody),
      fromThisDesktop: Boolean(input.fromThisDesktop)
    },
    executable
  ) as PopupIntentDecision
}

export function rustEvaluateSessionPermission(
  permission: string,
  mediaTypes?: readonly string[],
  executable?: string
): SessionPermissionEvaluation {
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: Rust evaluate_session_permission returns SessionPermissionEvaluation.
  return invokeBrowserPolicySync(
    {
      op: 'evaluate_session_permission',
      permission,
      mediaTypes: mediaTypes ? [...mediaTypes] : null
    },
    executable
  ) as SessionPermissionEvaluation
}

export function rustNormalizeCookieDomain(domain: string, executable?: string): string | null {
  const res = invokeBrowserPolicySync({ op: 'normalize_cookie_domain', domain }, executable)
  return typeof res === 'string' ? res : null
}

export function rustCookieDomainInImportedScope(
  importedDomains: readonly string[],
  candidateDomain: string,
  hostOnly: boolean,
  executable?: string
): boolean {
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: Rust cookie_domain_in_imported_scope returns { inScope: boolean }.
  const res = invokeBrowserPolicySync(
    {
      op: 'cookie_domain_in_imported_scope',
      importedDomains: [...importedDomains],
      candidateDomain,
      hostOnly
    },
    executable
  ) as { inScope: boolean }
  return Boolean(res.inScope)
}

export function rustReadPageChange(
  reply: unknown,
  executable?: string
): BudgetedPageChangeResult | null {
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: Rust read_page_change returns BudgetedPageChangeResult | null.
  return (invokeBrowserPolicySync({ op: 'read_page_change', reply }, executable) ??
    null) as BudgetedPageChangeResult | null
}

export function rustBuildSnapshotArgs(
  options: BrowserSnapshotOptions,
  executable?: string
): string[] {
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: Rust build_snapshot_args returns { args: string[] }.
  const res = invokeBrowserPolicySync(
    {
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
    },
    executable
  ) as { args: string[] }
  return res.args
}

export function rustCheckTextArgumentBudget(
  text: string,
  executable?: string
): TextArgumentBudgetResult {
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: Rust check_text_argument_budget returns TextArgumentBudgetResult.
  return invokeBrowserPolicySync(
    { op: 'check_text_argument_budget', text },
    executable
  ) as TextArgumentBudgetResult
}
