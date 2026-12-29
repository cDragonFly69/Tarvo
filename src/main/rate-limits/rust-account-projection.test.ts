import { describe, expect, test } from 'vitest'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  evaluateCodexIdentityMatchViaRust,
  isSameClaudeLoginViaRust,
  normalizeAccountFingerprintViaRust,
  parseClaudeAccountMetadataViaRust,
  parseCodexAccountMetadataViaRust,
  projectAntigravityAccountStateViaRust,
  projectCcSwitchNativeAccountViaRust,
  projectProviderGroupsViaRust,
  projectSubscriptionProvidersViaRust
} from './rust-account-projection-client'
import { callRustQuotaCatalog } from './rust-quota-catalog-process'
import { readCcSwitchNativeAccount } from '../cc-switch/cc-switch-native-account'
import { projectAntigravityAccountState } from '../antigravity/native-account-state'
import { readClaudeFolderLoginAsync } from '../claude-accounts/sign-in/claude-account-folder'
import { CodexAccountIdentity } from '../codex-accounts/credentials/codex-account-identity'
import { getSystemCodexHomePath } from '../codex/configuration/homes/codex-home-paths'

describe('Domain 7.3 Rust account projection (real tavro-rust binary)', () => {
  test('account fingerprint normalization prevents delimiter collisions and normalizes case', async () => {
    const [a, b, c, d] = await Promise.all([
      normalizeAccountFingerprintViaRust({
        provider: 'Codex',
        providerAccountId: 'acct|ws|1',
        workspaceAccountId: '2',
        email: '  Alice@Example.COM '
      }),
      normalizeAccountFingerprintViaRust({
        provider: 'codex',
        providerAccountId: 'acct',
        workspaceAccountId: 'ws|1|2',
        email: 'alice@example.com'
      }),
      normalizeAccountFingerprintViaRust({
        provider: 'claude',
        organizationUuid: 'org-1',
        email: 'ALICE@EXAMPLE.COM'
      }),
      normalizeAccountFingerprintViaRust({
        provider: 'antigravity',
        subject: 'google-sub-42',
        email: 'alice@gmail.com'
      })
    ])

    expect(a.strength).toBe('strong')
    expect(b.strength).toBe('strong')
    expect(a.fingerprint).not.toBe(b.fingerprint)
    expect(a.normalizedEmail).toBe('alice@example.com')
    expect(c.strength).toBe('strong')
    expect(c.fingerprint).toContain('claude|org|')
    expect(d.strength).toBe('strong')
    expect(d.fingerprint).toContain('antigravity|sub|')
  })

  test('BUG-009 mutual exclusion matrix hides native placeholder when official or subscription account exists', async () => {
    const groups = await projectProviderGroupsViaRust([
      {
        app: 'codex',
        providers: [
          {
            id: 'account:system',
            name: 'alice@example.com',
            current: false,
            authentication: 'official',
            models: [],
            subscription: true,
            accountFingerprint: 'codex|id|4:acc1|ws|3:ws1'
          },
          {
            id: 'account:managed-dup',
            name: 'Work (alice@example.com)',
            current: true,
            authentication: 'official',
            models: [],
            subscription: true,
            accountFingerprint: 'codex|id|4:acc1|ws|3:ws1'
          }
        ]
      },
      {
        app: 'claude',
        providers: [
          {
            id: 'ccs-official',
            name: 'Claude Official',
            current: true,
            authentication: 'official',
            models: []
          }
        ]
      },
      {
        app: 'claude',
        providers: [
          {
            id: 'ccs-third-party',
            name: 'Third Party API',
            current: false,
            authentication: 'api',
            models: []
          }
        ]
      },
      {
        app: 'antigravity',
        providers: [
          {
            id: 'antigravity-account:a1',
            name: 'dev@gmail.com',
            current: true,
            authentication: 'api',
            models: []
          }
        ]
      },
      {
        app: 'antigravity',
        providers: []
      },
      {
        app: 'dsh',
        providers: []
      }
    ])

    // Codex with duplicate subscription fingerprint: deduped to 1, current preserved, showNative=false
    expect(groups[0]?.showNative).toBe(false)
    expect(groups[0]?.providers).toHaveLength(1)
    expect(groups[0]?.providers[0]?.current).toBe(true)
    expect(groups[0]?.dedupedCount).toBe(1)

    // Claude with official provider: showNative=false
    expect(groups[1]?.showNative).toBe(false)

    // Claude with only third-party API provider: showNative=true
    expect(groups[2]?.showNative).toBe(true)

    // Antigravity with any saved provider: showNative=false; empty: showNative=true
    expect(groups[3]?.showNative).toBe(false)
    expect(groups[4]?.showNative).toBe(true)

    // DSH with empty providers: showNative=true
    expect(groups[5]?.showNative).toBe(true)
  })

  test('non-sensitive metadata parsing & identity matching preserve JS semantics (including U+0085 NEL)', async () => {
    const codexMeta = await parseCodexAccountMetadataViaRust({
      authMode: 'chatgpt',
      email: '  dev@example.com\u0085',
      chatgptAccountId: 'acct-99',
      chatgptPlanType: 'pro'
    })
    expect(codexMeta.authKind).toBe('oauth')
    expect(codexMeta.authSourceLabel).toBe('chatgpt')
    expect(codexMeta.email).toBe('dev@example.com\u0085')
    expect(codexMeta.workspaceLabel).toBe('Personal (Pro)')
    expect(codexMeta.providerAccountId).toBe('acct-99')
    expect(codexMeta.fingerprint).toBeTruthy()

    const match = await evaluateCodexIdentityMatchViaRust(
      { email: 'old@example.com', providerAccountId: 'acct-99' },
      { email: 'renamed@example.com', providerAccountId: 'acct-99' }
    )
    expect(match).toEqual({ contradicts: false, matchesManaged: true })

    const claudeMeta = await parseClaudeAccountMetadataViaRust({
      emailAddress: '  claude@example.com ',
      organizationUuid: 'org-abc',
      organizationName: 'Acme'
    })
    expect(claudeMeta?.email).toBe('claude@example.com')
    expect(claudeMeta?.organizationUuid).toBe('org-abc')
    expect(claudeMeta?.fingerprint).toContain('claude|org|')

    expect(
      await isSameClaudeLoginViaRust(
        { email: 'Claude@Example.com', organizationUuid: 'org-abc' },
        { email: 'claude@example.com', organizationUuid: null }
      )
    ).toBe(true)
  })

  test('redaction audit rejects any sensitive credential keys without echoing secret values', async () => {
    const secretSentinel = 'sk-live-SUPER-SECRET-TOKEN-999999'
    const sensitivePayloads: { op: string; payload: Record<string, unknown> }[] = [
      {
        op: 'parseCodexAccountMetadata',
        payload: {
          input: { authMode: 'chatgpt', email: 'a@b.com', accessToken: secretSentinel }
        }
      },
      {
        op: 'projectAntigravityAccountState',
        payload: {
          input: {
            accounts: [
              {
                id: 'a1',
                email: 'a@b.com',
                subject: 'sub-1',
                hasAvatarUrl: false,
                authMethod: 'oauth-personal',
                credentials: secretSentinel,
                createdAt: 1,
                updatedAt: 1
              }
            ],
            selectedAccountId: null,
            activeAccountId: null,
            current: null
          }
        }
      },
      {
        op: 'parseClaudeAccountMetadata',
        payload: {
          input: { emailAddress: 'a@b.com', refresh_token: secretSentinel }
        }
      }
    ]

    for (const { op, payload } of sensitivePayloads) {
      await expect(callRustQuotaCatalog(op, payload)).rejects.toThrow(
        /sensitive credential field rejected/
      )
      try {
        await callRustQuotaCatalog(op, payload)
      } catch (err) {
        expect(String(err)).not.toContain(secretSentinel)
      }
    }
  })

  test('explicitly fails when tavro-rust binary is missing (no silent fallback)', async () => {
    await expect(
      normalizeAccountFingerprintViaRust(
        { provider: 'codex', email: 'a@b.com' },
        { executable: '/nonexistent/path/to/tavro-rust-missing' }
      )
    ).rejects.toThrow()
  })

  test('end-to-end TS host entrypoints delegate to Rust without passing credentials', async () => {
    // 1. CC Switch native account & subscription providers
    const nativeAcc = await readCcSwitchNativeAccount(getSystemCodexHomePath(), 'next-turn', {
      getSettings: () => ({ codexManagedAccounts: [] }),
      readCodexAccounts: async () => ({
        accounts: [],
        activeAccountId: null,
        systemDefault: {
          hasAuth: true,
          authKind: 'oauth',
          email: 'sys@example.test',
          providerAccountId: null,
          workspaceLabel: null
        }
      })
    })
    expect(nativeAcc).toEqual({
      kind: 'account',
      accountId: 'system',
      email: 'sys@example.test',
      source: 'next-turn'
    })

    const subProviders = await projectSubscriptionProvidersViaRust({
      app: 'codex',
      activeAccountId: 'm1',
      systemDefaultEmail: 'sys@example.test',
      accounts: [
        { id: 'm1', email: 'work@example.test', displayName: 'Work' },
        { id: 'w1', email: 'wsl@example.test', managedRuntime: 'wsl' }
      ]
    })
    expect(subProviders.map((p) => ({ id: p.id, name: p.name, current: p.current }))).toEqual([
      { id: 'account:system', name: 'sys@example.test', current: false },
      { id: 'account:m1', name: 'Work (work@example.test)', current: true }
    ])

    // 1b. Strong-identity folding for same workspace vs preservation for distinct workspaces
    const foldedCodex = await projectSubscriptionProvidersViaRust({
      app: 'codex',
      activeAccountId: 'team-1',
      systemDefaultEmail: 'dup@example.test',
      systemDefaultProviderAccountId: 'ws-team-1',
      systemDefaultWorkspaceAccountId: 'ws-team-1',
      accounts: [
        {
          id: 'team-1',
          email: 'dup@example.test',
          providerAccountId: 'ws-team-1',
          workspaceAccountId: 'ws-team-1'
        }
      ]
    })
    expect(foldedCodex.map((p) => ({ id: p.id, current: p.current }))).toEqual([
      { id: 'account:team-1', current: true }
    ])

    const distinctWorkspaces = await projectSubscriptionProvidersViaRust({
      app: 'codex',
      activeAccountId: 'team-1',
      systemDefaultEmail: 'dup@example.test',
      systemDefaultProviderAccountId: 'ws-personal',
      systemDefaultWorkspaceAccountId: 'ws-personal',
      accounts: [
        {
          id: 'team-1',
          email: 'dup@example.test',
          providerAccountId: 'ws-team-1',
          workspaceAccountId: 'ws-team-1'
        }
      ]
    })
    expect(distinctWorkspaces.map((p) => ({ id: p.id, current: p.current }))).toEqual([
      { id: 'account:system', current: false },
      { id: 'account:team-1', current: true }
    ])

    // 2. Antigravity account state projection (credentials stripped before Rust)
    const agState = await projectAntigravityAccountState(
      {
        selectedAccountId: 'ag-1',
        accounts: [
          {
            id: 'ag-1',
            email: 'ag@example.test',
            subject: 'sub-ag-1',
            authMethod: 'oauth-personal',
            credentials: JSON.stringify({
              access_token: 'secret-access-token',
              tier_display_name: 'Google AI Pro'
            }),
            createdAt: 100,
            updatedAt: 200
          }
        ]
      },
      {
        contents: JSON.stringify({ access_token: 'secret-access-token' }),
        authMethod: 'oauth-personal',
        identity: {
          issuer: 'https://accounts.google.com',
          subject: 'sub-ag-1',
          email: 'ag@example.test'
        },
        accessToken: 'secret-access-token',
        refreshToken: 'secret-refresh-token'
      },
      {
        id: 'ag-1',
        email: 'ag@example.test',
        subject: 'sub-ag-1',
        authMethod: 'oauth-personal',
        credentials: JSON.stringify({
          access_token: 'secret-access-token',
          tier_display_name: 'Google AI Pro'
        }),
        createdAt: 100,
        updatedAt: 200
      }
    )
    expect(agState.activeAccountId).toBe('ag-1')
    expect(agState.accounts[0]?.planType).toBe('Google AI Pro')
    expect(agState.currentAccount?.planType).toBe('Google AI Pro')
    expect(JSON.stringify(agState)).not.toContain('secret-access-token')
    expect(JSON.stringify(agState)).not.toContain('secret-refresh-token')

    // 3. Claude folder login & Codex managed home metadata via temp files
    const dir = mkdtempSync(join(tmpdir(), 'tavro-73-'))
    try {
      const claudeStatePath = join(dir, '.claude.json')
      writeFileSync(
        claudeStatePath,
        JSON.stringify({
          oauthAccount: {
            emailAddress: 'claude-user@example.test',
            organizationUuid: 'org-73',
            organizationName: 'Org 73'
          }
        })
      )
      const claudeLogin = await readClaudeFolderLoginAsync(claudeStatePath)
      expect(claudeLogin).toEqual({
        email: 'claude-user@example.test',
        organizationUuid: 'org-73',
        organizationName: 'Org 73'
      })

      const jwtPayload = Buffer.from(
        JSON.stringify({
          email: 'codex-user@example.test',
          'https://api.openai.com/auth': {
            chatgpt_account_id: 'acct-73',
            chatgpt_plan_type: 'team'
          }
        })
      ).toString('base64url')
      writeFileSync(
        join(dir, 'auth.json'),
        JSON.stringify({
          auth_mode: 'chatgpt',
          tokens: {
            access_token: 'secret-codex-access-token',
            id_token: `eyJhbGciOiJub25lIn0.${jwtPayload}.sig`
          }
        })
      )
      const codexIdentity = new CodexAccountIdentity((p) => p)
      const resolved = await codexIdentity.readFromHome(dir, 'acc-1')
      expect(resolved).toEqual({
        email: 'codex-user@example.test',
        providerAccountId: 'acct-73',
        workspaceLabel: 'Team',
        workspaceAccountId: null
      })
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }

    // 4. Direct Rust projection check for signed-out system default
    const signedOut = await projectCcSwitchNativeAccountViaRust({
      normalizedHome: '/home/.codex',
      normalizedSystemCodexHome: '/home/.codex',
      source: 'next-turn',
      managedAccounts: [],
      systemDefault: { hasAuth: false, authKind: 'none', email: null }
    })
    expect(signedOut).toEqual({ kind: 'signed-out', source: 'next-turn' })

    // 5. Direct Rust Antigravity state projection check for null current
    const emptyAg = await projectAntigravityAccountStateViaRust({
      accounts: [],
      selectedAccountId: null,
      activeAccountId: null,
      current: null
    })
    expect(emptyAg).toEqual({
      accounts: [],
      activeAccountId: null,
      selectedAccountId: null,
      currentAccount: null
    })
  })
})
