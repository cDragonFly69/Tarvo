import { afterEach, expect, it, vi } from 'vitest'

const runProcess = vi.fn()
vi.mock('@tavro/process-host', () => ({ runProcess: (...args: unknown[]) => runProcess(...args) }))

const { runSandboxEgressProbe } = await import('../vm/shield-vm-egress-probe')
const { endpointAuthorization } = await import('../vm/shield-vm-bridge-proxy')

afterEach(() => {
  runProcess.mockReset()
})

it('treats a sandbox that resolves but cannot reach the API as offline', async () => {
  runProcess.mockResolvedValue({
    code: 0,
    stdout: '{"ok":false,"dns":true,"https":false,"reason":"ECONNREFUSED"}\n',
    stderr: '',
    timedOut: false,
    outputTruncated: false
  })
  await expect(
    runSandboxEgressProbe('unix:///local', 'tavro-agent', 'dev-abc123')
  ).resolves.toEqual({
    ok: false,
    dns: true,
    https: false,
    reason: 'ECONNREFUSED'
  })
})

it('treats a sandbox without tunnel DNS as offline even when HTTPS is unreachable', async () => {
  runProcess.mockResolvedValue({
    code: 0,
    stdout: '{"ok":false,"dns":false,"https":false,"reason":"ENOTFOUND"}\n',
    stderr: '',
    timedOut: false,
    outputTruncated: false
  })
  const result = await runSandboxEgressProbe('unix:///local', 'tavro-agent', 'dev-abc123')
  expect(result.ok).toBe(false)
  expect(result.dns).toBe(false)
})

it('passes only when DNS resolves and the AI endpoint answers inside the sandbox', async () => {
  runProcess.mockResolvedValue({
    code: 0,
    stdout: '{"ok":true,"dns":true,"https":true}\n',
    stderr: '',
    timedOut: false,
    outputTruncated: false
  })
  await expect(
    runSandboxEgressProbe('unix:///local', 'tavro-agent', 'dev-abc123')
  ).resolves.toEqual({
    ok: true,
    dns: true,
    https: true
  })
  expect(runProcess.mock.calls[0]?.[0]).toMatchObject({
    program: 'docker',
    args: expect.arrayContaining(['--host', 'unix:///local', 'exec', 'tavro-agent', 'node'])
  })
})

it('fails closed when the probe process times out or returns garbage', async () => {
  runProcess.mockResolvedValue({
    code: 0,
    stdout: '{"ok":true,"dns":true,"https":true}\n',
    stderr: '',
    timedOut: true,
    outputTruncated: false
  })
  await expect(
    runSandboxEgressProbe('unix:///local', 'tavro-agent', 'dev-abc123')
  ).resolves.toMatchObject({ ok: false })
  runProcess.mockResolvedValue({
    code: 0,
    stdout: 'not-json\n',
    stderr: '',
    timedOut: false,
    outputTruncated: false
  })
  await expect(
    runSandboxEgressProbe('unix:///local', 'tavro-agent', 'dev-abc123')
  ).resolves.toMatchObject({ ok: false })
})

it('derives the bridge Basic credential from the endpoint URL and refuses a bare port', () => {
  expect(endpointAuthorization('http://tavro-executor:secret@127.0.0.1:43123')).toBe(
    `Basic ${Buffer.from('tavro-executor:secret').toString('base64')}`
  )
  expect(() => endpointAuthorization('http://127.0.0.1:43123')).toThrow(
    'Missing managed endpoint credential'
  )
})
