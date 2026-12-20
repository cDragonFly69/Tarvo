import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import {
  WorkspaceSetupPolicyRustUnavailableError,
  createRustWorkspaceSetupPolicyClient,
  disposeSharedWorkspaceSetupPolicyWorker
} from './rust-workspace-setup-policy-client'
import { createSetupCompletionScanner } from '../orchestration/workers/launch/setup-completion-signal'
import { setupCompletionMarkerPrefix } from '../../../shared/agent-launch/startup/setup-completion-marker'

const rustBinaryPath = resolve(
  process.cwd(),
  'native/tavro-rust/.build',
  `${process.platform}-${process.arch}`,
  process.platform === 'win32' ? 'tavro-rust.exe' : 'tavro-rust'
)

describe('workspace setup policy & POSIX shell resolution via real tavro-rust binary', () => {
  afterAll(() => {
    disposeSharedWorkspaceSetupPolicyWorker()
  })

  it('skips setup terminal by default for bot-dispatched workers and prefers agent chat focus', async () => {
    const client = createRustWorkspaceSetupPolicyClient({ executable: rustBinaryPath })
    try {
      const decision = await client.evaluatePolicy({
        isBotWorker: true,
        repoSetupRunPolicy: 'run-by-default',
        hasSetupScript: true
      })
      expect(decision).toEqual({
        setupDecision: 'skip',
        runSetup: false,
        createSetupTerminal: false,
        activateSetupTerminal: false,
        preferAgentChatFocus: true,
        reason: 'bot_worker_skip_setup_by_default'
      })
    } finally {
      client.dispose()
    }
  })

  it('runs bot worker setup in background without stealing focus when explicitly opted in', async () => {
    const client = createRustWorkspaceSetupPolicyClient({ executable: rustBinaryPath })
    try {
      const decision = await client.evaluatePolicy({
        isBotWorker: true,
        requestedSetup: 'inherit',
        repoSetupRunPolicy: 'run-by-default',
        botWorkerAutoSetupEnabled: true,
        hasSetupScript: true
      })
      expect(decision.setupDecision).toBe('run')
      expect(decision.runSetup).toBe(true)
      expect(decision.createSetupTerminal).toBe(true)
      expect(decision.activateSetupTerminal).toBe(false)
      expect(decision.preferAgentChatFocus).toBe(true)
    } finally {
      client.dispose()
    }
  })

  it('fails explicitly when tavro-rust binary is missing instead of falling back silently', async () => {
    const client = createRustWorkspaceSetupPolicyClient({
      executable: '/nonexistent/tavro-rust-missing'
    })
    try {
      await expect(client.resolvePosixShell({})).rejects.toThrow(
        WorkspaceSetupPolicyRustUnavailableError
      )
    } finally {
      client.dispose()
    }
  })

  it.skipIf(process.platform === 'win32')(
    'resolves absolute POSIX shell and executes observed setup script even with empty PATH (no exit 127)',
    async () => {
      const dir = mkdtempSync(join(tmpdir(), 'tavro-setup-shell-'))
      try {
        const scriptPath = join(dir, 'setup-runner.sh')
        writeFileSync(scriptPath, 'echo "setup-ok"\nexit 0\n', { mode: 0o755 })
        const token = 'tok-empty-path'
        const client = createRustWorkspaceSetupPolicyClient({ executable: rustBinaryPath })
        let built: Awaited<ReturnType<typeof client.buildPosixSetupCommand>>
        try {
          built = await client.buildPosixSetupCommand({
            runnerScriptPath: scriptPath,
            completionMarkerPrefix: setupCompletionMarkerPrefix(token)
          })
        } finally {
          client.dispose()
        }

        expect(built.shell.executable.startsWith('/')).toBe(true)
        expect(built.runnerCommand.startsWith('/')).toBe(true)
        expect(built.command.startsWith('/')).toBe(true)
        expect(built.command).not.toMatch(/^bash\b/)

        // Execute with stripped PATH="" to guarantee `bash: bash: command not found (127)` cannot recur.
        const output = execFileSync('/bin/sh', ['-c', built.command], {
          env: { PATH: '', HOME: dir },
          encoding: 'utf8'
        })
        let exitCode: number | null = null
        createSetupCompletionScanner(token, (code) => {
          exitCode = code
        }).scan(output)
        expect(output).toContain('setup-ok')
        expect(exitCode).toBe(0)
      } finally {
        rmSync(dir, { recursive: true, force: true })
      }
    }
  )
})
