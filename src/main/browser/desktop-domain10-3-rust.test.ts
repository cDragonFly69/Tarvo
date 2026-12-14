import { describe, expect, it } from 'vitest'
import { runProcessSync } from '@tavro/process-host'
import {
  BrowserPolicyRustUnavailableError,
  resolveBrowserPolicyRustExecutable,
  rustBuildSnapshotArgs,
  rustCheckTextArgumentBudget,
  rustCookieDomainInImportedScope,
  rustEvaluateGuestNavigation,
  rustEvaluatePopupIntent,
  rustEvaluateSessionPermission,
  rustNormalizeBrowserNavigationUrl,
  rustNormalizeCookieDomain,
  rustReadPageChange,
  rustToExternalAppUrl
} from './rust-browser-policy-client'
import {
  PasswordVaultRustUnavailableError,
  rustDecideBrowserPasswordSave,
  rustMatchBrowserPasswordEntries,
  rustParseBrowserPasswordCsv,
  rustPlanPasswordImportMerge,
  rustValidateVaultEnvelope,
  rustValidateVaultIndex
} from '../browser-passwords/rust-password-vault-client'
import {
  CodeWorkbenchRustUnavailableError,
  rustAcceptsCodeBridgeUpgrade,
  rustIsCodeWorkspaceNavigation,
  rustParseCodeAuthCookie,
  rustParseCodeServerCommand,
  rustParseCodeServerOpenRequest,
  rustPathInsideCodeWorkspace,
  rustValidateCodeExtensionManifest,
  rustValidateCodeExtensionState,
  rustValidateCodeServerOrigin,
  rustValidateCodeServerPortJson
} from '../code-workbench/rust-code-workbench-client'

describe('Domain 10.3 Rust desktop browser, password vault, and code workbench boundaries', () => {
  it('registers all 10.1, 10.2, and 10.3 desktop capabilities in release binary', () => {
    const bin = resolveBrowserPolicyRustExecutable()
    const res = runProcessSync({
      program: bin,
      args: ['capabilities'],
      timeoutMs: 5_000,
      maxOutputBytes: 1024 * 1024
    })
    expect(res.code).toBe(0)
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: capabilities emits JSON with implemented array.
    const parsed = JSON.parse(res.stdout) as { implemented: string[] }
    for (const cap of [
      'desktop.window-bounds',
      'desktop.updater-policy',
      'desktop.updater-manifest',
      'desktop.menu-rules',
      'desktop.tray-state',
      'desktop.notification-policy',
      'desktop.windows-metadata',
      'desktop.dpapi-metadata',
      'desktop.browser-navigation',
      'desktop.browser-snapshot',
      'desktop.password-vault',
      'desktop.code-workbench'
    ]) {
      expect(parsed.implemented).toContain(cap)
    }
  })

  it('enforces browser navigation, external protocol, popup, permission, cookie, and snapshot budgets', () => {
    expect(rustNormalizeBrowserNavigationUrl('https://Example.COM:443/path?a=1')).toBe(
      'https://example.com/path?a=1'
    )
    expect(rustNormalizeBrowserNavigationUrl('javascript:alert(1)')).toBeNull()

    expect(rustEvaluateGuestNavigation('file:///etc/passwd')).toEqual({
      action: 'deny',
      reason: 'file_navigation_blocked'
    })
    expect(rustEvaluateGuestNavigation('blob:https://app.example.com/uuid')).toEqual({
      action: 'allow',
      normalizedUrl: 'blob:https://app.example.com/uuid'
    })
    expect(
      rustEvaluateGuestNavigation(
        'chrome-extension://exta/popup.html',
        'chrome-extension://extb/index.html'
      ).action
    ).toBe('deny')
    expect(
      rustEvaluateGuestNavigation(
        'chrome-extension://exta/popup.html',
        'chrome-extension://exta/index.html'
      ).action
    ).toBe('allow')

    expect(rustToExternalAppUrl('javascript:alert(1)')).toBeNull()
    expect(rustToExternalAppUrl('slack://open?team=T1')).toBe('slack://open?team=T1')

    const oauthPopup = rustEvaluatePopupIntent({
      url: 'https://auth.example.com/authorize?client_id=abc&redirect_uri=https://app.example.com/cb&response_type=code',
      frameName: '',
      disposition: 'foreground-tab',
      fromThisDesktop: true
    })
    expect(oauthPopup.isOauth).toBe(true)
    expect(oauthPopup.isNewTabIntent).toBe(false)

    const mediaPerm = rustEvaluateSessionPermission('media', ['audio', 'video'])
    expect(mediaPerm.autoGranted).toBe(false)
    expect(mediaPerm.sitePermissions).toEqual(['camera', 'microphone'])
    expect(rustEvaluateSessionPermission('fullscreen').autoGranted).toBe(true)

    expect(rustNormalizeCookieDomain('.Example.COM')).toBe('example.com')
    expect(rustNormalizeCookieDomain('bad/domain')).toBeNull()
    expect(rustCookieDomainInImportedScope(['app.example.com'], 'example.com', false)).toBe(true)
    expect(rustCookieDomainInImportedScope(['app.example.com'], 'example.com', true)).toBe(false)

    const longLine = `button "${'a'.repeat(250)}" ref=e99`
    const delta = rustReadPageChange({
      snapshot: { kind: 'delta', treeChange: { lines: [longLine], deleteCount: 2 } }
    })
    expect(delta?.kind).toBe('lines')
    expect(delta?.truncated).toBe(true)
    expect(delta?.lines?.[0].endsWith('… [ref=e99]')).toBe(true)
    expect(rustBuildSnapshotArgs({ interactive: true, depth: 3, delta: true })).toEqual([
      'snapshot',
      '-i',
      '-d',
      '3',
      '--delta'
    ])
    expect(rustCheckTextArgumentBudget('a'.repeat(8193)).allowed).toBe(false)
    expect(rustCheckTextArgumentBudget('hello').allowed).toBe(true)
  })

  it('enforces password vault origin matching, CSV import, merge planning, save decisions, and schema validation', () => {
    const matched = rustMatchBrowserPasswordEntries(
      [
        { id: '1', origin: 'https://login.example.com', updatedAt: 10, lastUsedAt: 20 },
        { id: '2', origin: 'https://www.example.com', updatedAt: 5, lastUsedAt: null },
        { id: '3', origin: 'https://bob.github.io', updatedAt: 5, lastUsedAt: null }
      ],
      'https://login.example.com'
    )
    expect(matched).toEqual({ exactIds: ['1'], sameSiteIds: ['2'] })

    const csv = rustParseBrowserPasswordCsv(
      '\uFEFFurl,username,password,note\n"https://example.com/login","alice","s""ecret","note1"'
    )
    expect(csv.error).toBeUndefined()
    expect(csv.rows[0]?.password).toBe('s"ecret')

    const plan = rustPlanPasswordImportMerge(
      [{ id: 'e1', origin: 'https://example.com', username: 'alice' }],
      [
        { origin: 'https://example.com/signin', username: 'alice', password: 'pw1' },
        { origin: 'https://new.example.com', username: 'bob', password: 'pw2' },
        { origin: 'https://new.example.com', username: 'bob', password: 'pw2' },
        { origin: 'javascript:alert(1)', username: 'x', password: 'pw' }
      ],
      1_700_000_000
    )
    expect(plan.map((p) => p.action)).toEqual([
      'existing_check',
      'insert',
      'batch_duplicate',
      'invalid'
    ])

    expect(
      rustDecideBrowserPasswordSave({
        username: 'alice',
        password: 'new',
        formKind: 'login',
        saved: [{ id: 'e1', username: 'alice', password: 'old' }]
      })
    ).toEqual({ kind: 'update', entryId: 'e1', username: 'alice', password: 'new' })

    expect(
      rustValidateVaultEnvelope(
        JSON.stringify({
          version: 1,
          format: 'tavro-browser-passwords-v1',
          index: 'sealed',
          passwords: { e1: 'sealed-pw' }
        })
      ).valid
    ).toBe(true)
    expect(rustValidateVaultEnvelope('{"version":2}').valid).toBe(false)
    expect(
      rustValidateVaultIndex(
        JSON.stringify({
          entries: [
            {
              id: 'e1',
              origin: 'https://example.com',
              username: 'alice',
              createdAt: 1,
              updatedAt: 2,
              lastUsedAt: null
            }
          ],
          neverOrigins: []
        })
      ).valid
    ).toBe(true)
  })

  it('enforces code workbench origin, auth cookie, upgrade token, navigation, state, and manifest validation', () => {
    expect(rustValidateCodeServerOrigin('http://127.0.0.1:32100')).toBe(32100)
    expect(() => rustValidateCodeServerOrigin('http://example.com:32100')).toThrow('loopback')
    expect(rustValidateCodeServerPortJson('32100')).toBe(32100)
    expect(() => rustValidateCodeServerPortJson('70000')).toThrow('invalid')

    expect(rustParseCodeAuthCookie(['code-session=abc; Path=/; HttpOnly; SameSite=Lax'])).toEqual({
      name: 'code-session',
      value: 'abc'
    })
    expect(() => rustParseCodeAuthCookie(['plain=abc'])).toThrow('authenticated')

    expect(rustAcceptsCodeBridgeUpgrade('/secret', undefined, 'secret')).toBe(true)
    expect(rustAcceptsCodeBridgeUpgrade('/secret', 'https://evil.test', 'secret')).toBe(false)

    expect(
      rustParseCodeServerOpenRequest({
        sessionId: 'sess-1',
        worktreeId: 'repo::/tmp/proj',
        root: '/tmp/proj',
        executionHostId: 'local',
        dark: true
      })
    ).toMatchObject({ sessionId: 'sess-1', executionHostId: 'local' })
    expect(() => rustParseCodeServerCommand({ kind: 'openFile', path: '../etc/passwd' })).toThrow()
    expect(rustPathInsideCodeWorkspace('/tmp/proj', '/tmp/proj/src/index.ts')).toBe(true)
    expect(rustPathInsideCodeWorkspace('/tmp/proj', '/tmp/other')).toBe(false)
    expect(
      rustIsCodeWorkspaceNavigation(
        'http://127.0.0.1:32100/?folder=/tmp/proj',
        'http://127.0.0.1:32100',
        '/tmp/proj'
      )
    ).toBe(true)

    expect(
      rustValidateCodeExtensionState(
        { type: 'state', root: '/tmp/proj', dirtyCount: 1, dirtyFiles: ['a.ts'] },
        '/tmp/proj'
      )
    ).toEqual({ valid: true, ready: true })
    expect(
      rustValidateCodeExtensionState(
        { type: 'state', root: '/tmp/proj', dirtyCount: 1, dirtyFiles: ['bad\u202efile.ts'] },
        '/tmp/proj'
      ).valid
    ).toBe(false)

    expect(
      rustValidateCodeExtensionManifest(
        JSON.stringify({
          name: 'tavro-bridge',
          publisher: 'tavro',
          version: '1.0.0',
          engines: { vscode: '^1.90.0' }
        })
      )
    ).toEqual({ valid: true, id: 'tavro.tavro-bridge', version: '1.0.0' })
    expect(rustValidateCodeExtensionManifest('{"name":"broken"}').valid).toBe(false)
  })

  it('throws explicit unavailable errors when tavro-rust binary is missing (zero silent fallback)', () => {
    const missing = '/nonexistent/path/to/tavro-rust'
    expect(() => rustEvaluateGuestNavigation('https://example.com', null, missing)).toThrow(
      BrowserPolicyRustUnavailableError
    )
    expect(() => rustParseBrowserPasswordCsv('url,username,password', missing)).toThrow(
      PasswordVaultRustUnavailableError
    )
    expect(() => rustValidateCodeServerOrigin('http://127.0.0.1:32100', missing)).toThrow(
      CodeWorkbenchRustUnavailableError
    )
  })
})
