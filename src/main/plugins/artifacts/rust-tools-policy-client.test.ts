import { existsSync, mkdtempSync, mkdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { createRustToolsPolicyClient } from './rust-tools-policy-client'

const rustBinaryPath = resolve(
  process.cwd(),
  'native/tavro-rust/.build',
  `${process.platform}-${process.arch}`,
  process.platform === 'win32' ? 'tavro-rust.exe' : 'tavro-rust'
)

const tempDirs: string[] = []
const clients: ReturnType<typeof createRustToolsPolicyClient>[] = []

function makeTempDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix))
  tempDirs.push(dir)
  return dir
}

afterEach(() => {
  for (const client of clients.splice(0)) {
    client.dispose()
  }
  for (const dir of tempDirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true })
  }
})

describe('RustToolsPolicyClient', () => {
  it('fails explicitly when tavro-rust binary is missing without silent fallback', async () => {
    const client = createRustToolsPolicyClient('/nonexistent/tavro-rust-binary')
    clients.push(client)

    await expect(client.matchRelayToolPath('/bot-tools/cred_123456/mcp')).rejects.toThrow()
  })

  it.runIf(existsSync(rustBinaryPath))(
    'executes containment, plugin policy, relay matching, and tool hook normalization against real tavro-rust',
    async () => {
      const client = createRustToolsPolicyClient(rustBinaryPath)
      clients.push(client)

      const root = makeTempDir('tavro-rust-tools-e2e-')
      const pluginDir = join(root, 'plugin')
      mkdirSync(join(pluginDir, 'locales'), { recursive: true })
      writeFileSync(join(pluginDir, 'locales', 'pt-BR.json'), '{"hello":"olá"}', 'utf8')
      const outside = join(root, 'outside.txt')
      writeFileSync(outside, 'secret', 'utf8')
      if (process.platform !== 'win32') {
        symlinkSync(outside, join(pluginDir, 'escape.txt'))
      }

      const resolved = await client.resolveContainedArtifact({
        rootDir: pluginDir,
        relativePath: 'locales/pt-BR.json',
        kind: 'file',
        maxBytes: 1024
      })
      expect(resolved).toContain('pt-BR.json')

      if (process.platform !== 'win32') {
        await expect(
          client.resolveContainedArtifact({
            rootDir: pluginDir,
            relativePath: 'escape.txt',
            kind: 'file',
            maxBytes: 1024
          })
        ).rejects.toThrow('outside the plugin directory')
      }

      const strict = await client.validateDeclaredArtifacts(
        pluginDir,
        [
          {
            label: 'language pack "pt-BR"',
            path: 'locales/pt-br.json',
            kind: 'file',
            maxBytes: 1024
          }
        ],
        false
      )
      expect(strict.ok).toBe(false)

      const activation = await client.evaluatePluginActivation({
        systemEnabled: true,
        killListBlocked: false,
        hasReleasePolicyError: false,
        qualifiedKey: 'acme.demo',
        currentConsentFingerprint: 'fp-v2',
        lists: {
          pluginConsents: { 'acme.demo': 'fp-v1' },
          disabledPlugins: [],
          requiredPlugins: []
        }
      })
      expect(activation).toEqual({ state: 'pending', needsReconsent: true })

      const relay = await client.matchRelayToolPath('/mcp-servers/server_01/mcp?x=1')
      expect(relay).toEqual({
        kind: 'tool',
        scope: 'host',
        credentialId: 'server_01'
      })
      expect(await client.matchRelayToolPath('/invalid/short/mcp')).toBeNull()

      const hookCall = await client.normalizeAgentToolCall({
        source: 'claude',
        hookEventName: 'PreToolUse',
        hookPayload: {
          tool_name: 'Bash',
          tool_input: { command: 'echo ok' },
          tool_use_id: 'call_abc'
        },
        workspaceId: 'ws-1',
        terminalId: 'term-1'
      })
      expect(hookCall).toEqual({
        phase: 'before',
        payload: {
          agent: 'claude',
          workspaceId: 'ws-1',
          terminalId: 'term-1',
          tool: 'Bash',
          input: { command: 'echo ok' },
          callId: 'call_abc'
        }
      })
    }
  )
})
