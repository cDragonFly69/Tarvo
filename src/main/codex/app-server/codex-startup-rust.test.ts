import { execFileSync } from 'node:child_process'
import { afterAll, describe, expect, it, vi } from 'vitest'
import { resolveRustRuntimePath } from '../../rust-runtime/rust-runtime-path'
import { codexConfiguredThreadProvider } from '../structured/threads/codex-configured-thread-provider'
import {
  CODEX_CONFIG_READ_COLD_START_TIMEOUT_MS,
  readCodexConfiguredLaunchDefaults
} from '../structured/launch/codex-configured-launch-defaults'
import {
  CodexRustStartupUnavailableError,
  classifyCodexStdoutLineViaRust,
  diagnoseCodexStartupFailureViaRust,
  disposeSharedCodexStartupWorker,
  parseCodexConfigReadViaRust,
  planCodexStartupViaRust,
  probeCodexStartupViaRust
} from './rust-codex-startup-client'

afterAll(() => {
  disposeSharedCodexStartupWorker()
})

describe('tavro-rust runtime-codex-startup E2E & regression', () => {
  it('exposes runtime.codex-startup in tavro-rust capabilities', () => {
    const binary = resolveRustRuntimePath()
    const raw = execFileSync(binary, ['capabilities'], { encoding: 'utf8' })
    const parsed = JSON.parse(raw) as { implemented: string[] }
    expect(parsed.implemented).toContain('runtime.codex-startup')
  })

  it('plans a 15s cold-start config/read budget instead of clamping to 3s', async () => {
    const planDefault = await planCodexStartupViaRust({
      callerTimeoutMs: null,
      isColdStart: true,
      phase: 'config_read'
    })
    expect(planDefault.effectiveTimeoutMs).toBe(CODEX_CONFIG_READ_COLD_START_TIMEOUT_MS)
    expect(planDefault.effectiveTimeoutMs).toBeGreaterThanOrEqual(15_000)
    expect(planDefault.slowWarningThresholdMs).toBe(3_000)

    const planExplicit = await planCodexStartupViaRust({
      callerTimeoutMs: 25_000,
      isColdStart: true,
      phase: 'config_read'
    })
    expect(planExplicit.effectiveTimeoutMs).toBe(25_000)
  })

  it('succeeds when simulated cold-start config/read takes >3s and filters startup noise', async () => {
    const script = [
      'printf "\\033[33mWARN booting codex with Bearer secret_token_123\\033[0m\\n"',
      'echo "INFO warming mcp cache sk-proj-999999999999"',
      'read line1',
      'echo \'{"method":"codex/boot","params":{"step":"init"}}\'',
      'echo \'{"id":1,"result":{"serverInfo":{"name":"slow-codex"}}}\'',
      'read line2',
      'read line3',
      'echo "WARN loading workspace config..."',
      'sleep 3.2',
      'echo \'{"id":2,"result":{"config":{"model":"gpt-5.4","model_provider":null}}}\'',
      'sleep 2'
    ].join('\n')

    const result = await probeCodexStartupViaRust({
      program: '/bin/sh',
      args: ['-c', script],
      initializeTimeoutMs: 6_000,
      configReadTimeoutMs: 10_000,
      readConfig: true,
      configCwd: '/tmp',
      httpProvider: 'dravion_openai_https'
    })

    expect(result.status).toBe('ready')
    expect(result.phase).toBe('complete')
    expect(result.configReadMs).toBeGreaterThanOrEqual(3_000)
    expect(result.noiseLinesSkipped).toBe(3)
    expect(result.notificationsSeen).toBe(1)
    expect(result.resolvedProvider).toBe('dravion_openai_https')
    expect(result.configuredDefaults?.model).toBe('gpt-5.4')
  }, 15_000)

  it('redacts secrets in noise lines and diagnostics and strips BOM on JSON-RPC frames', async () => {
    const noise = await classifyCodexStdoutLineViaRust(
      'INFO auth header Bearer super_secret_abc and key sk-proj-1234567890abcdef'
    )
    expect(noise.kind).toBe('noise_line')
    if (noise.kind === 'noise_line') {
      expect(noise.preview).not.toContain('super_secret_abc')
      expect(noise.preview).not.toContain('sk-proj-1234567890abcdef')
      expect(noise.preview).toContain('Bearer [REDACTED]')
      expect(noise.preview).toContain('[REDACTED_KEY]')
    }

    const bomFrame = await classifyCodexStdoutLineViaRust(
      '\uFEFF{"id":2,"result":{"config":{"model":"gpt-5.4"}}}'
    )
    expect(bomFrame.kind).toBe('json_rpc_response')

    const parsed = await parseCodexConfigReadViaRust(
      { config: { model: 'gpt-5.4', model_provider: 'openai' } },
      'dravion_openai_https'
    )
    expect(parsed.resolvedProvider).toBe('dravion_openai_https')
  })

  it('reports clear tiered diagnostics on genuine timeout and unexpected process exit', async () => {
    const hangScript = ['read line1', 'echo \'{"id":1,"result":{}}\'', 'sleep 10'].join('\n')
    const timedOut = await probeCodexStartupViaRust({
      program: '/bin/sh',
      args: ['-c', hangScript],
      initializeTimeoutMs: 3_000,
      configReadTimeoutMs: 250,
      readConfig: true
    })
    expect(timedOut.status).toBe('timed_out')
    expect(timedOut.phase).toBe('config_read')
    expect(timedOut.diagnostic?.kind).toBe('genuine_timeout')
    expect(timedOut.diagnostic?.summary).toContain('config/read')

    const crashScript = [
      'read line1',
      'echo \'{"id":1,"result":{}}\'',
      'read line2',
      'read line3',
      'echo "fatal config error OPENAI_API_KEY=sk-1234567890" >&2',
      'exit 42'
    ].join('\n')
    const exited = await probeCodexStartupViaRust({
      program: '/bin/sh',
      args: ['-c', crashScript],
      initializeTimeoutMs: 3_000,
      configReadTimeoutMs: 3_000,
      readConfig: true
    })
    expect(exited.status).toBe('process_exited')
    expect(exited.phase).toBe('config_read')
    expect(exited.diagnostic?.kind).toBe('process_exited')
    expect(exited.diagnostic?.summary).toContain('exit code 42')
    expect(exited.diagnostic?.summary).not.toContain('sk-1234567890')

    const slowDiag = await diagnoseCodexStartupFailureViaRust({
      phase: 'config_read',
      elapsedMs: 3_100,
      budgetMs: 15_000,
      processAlive: true,
      noiseLinesSkipped: 2,
      notificationsSeen: 1
    })
    expect(slowDiag.kind).toBe('cold_start_slow')
    expect(slowDiag.keepWaiting).toBe(true)
  })

  it('allows codexConfiguredThreadProvider to wait past 3s using Rust cold-start budget', async () => {
    const request = vi.fn(
      async (
        _method: string,
        _params?: Record<string, unknown>,
        options?: { timeoutMs?: number | null }
      ) => {
        expect(options?.timeoutMs).toBe(CODEX_CONFIG_READ_COLD_START_TIMEOUT_MS)
        return { config: { model_provider: null } }
      }
    )
    const provider = await codexConfiguredThreadProvider(
      { request, closed: false },
      '/synthetic',
      'dravion_openai_https',
      null
    )
    expect(provider).toBe('dravion_openai_https')
    expect(request).toHaveBeenCalledTimes(1)
  })

  it('throws CodexRustStartupUnavailableError explicitly when tavro-rust binary is missing', async () => {
    const missingPath = '/nonexistent/path/to/tavro-rust'
    await expect(
      planCodexStartupViaRust(
        { callerTimeoutMs: null, isColdStart: true, phase: 'config_read' },
        { executable: missingPath }
      )
    ).rejects.toThrow(CodexRustStartupUnavailableError)

    await expect(
      probeCodexStartupViaRust(
        { program: '/bin/sh', args: ['-c', 'exit 0'] },
        { executable: missingPath }
      )
    ).rejects.toThrow(CodexRustStartupUnavailableError)

    const prev = process.env.TAVRO_RUST_RUNTIME_PATH
    process.env.TAVRO_RUST_RUNTIME_PATH = missingPath
    disposeSharedCodexStartupWorker()
    try {
      const request = vi.fn()
      await expect(
        codexConfiguredThreadProvider({ request }, '/synthetic', 'dravion_openai_https', null)
      ).rejects.toThrow(CodexRustStartupUnavailableError)
      await expect(readCodexConfiguredLaunchDefaults({ request })).rejects.toThrow(
        CodexRustStartupUnavailableError
      )
      expect(request).not.toHaveBeenCalled()
    } finally {
      if (prev === undefined) {
        delete process.env.TAVRO_RUST_RUNTIME_PATH
      } else {
        process.env.TAVRO_RUST_RUNTIME_PATH = prev
      }
      disposeSharedCodexStartupWorker()
    }
  })
})
