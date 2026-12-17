import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { runProcess } from '@tavro/process-host'
import {
  claudeBackgroundArgs,
  claudeTextGenerationToolArgs
} from '../../../shared/text-generation/launch/claude-background-run-isolation'
import {
  CLAUDE_TEST_MODELS,
  type ClaudeReadiness,
  type ClaudeTestModel
} from '../../../shared/muyu/environment-check/claude-readiness'
import type { ClaudeStructuredInvocation } from '../../claude/structured/launch/claude-structured-launch-resolution'

type Resolve = (signal: AbortSignal) => Promise<ClaudeStructuredInvocation>
type Status = ClaudeReadiness['status']
const CLI_TIMEOUT = 8000
const CHAT_TIMEOUT = 45000
const RESPONSE_LIMIT = 128 * 1024

function classify(text: string): Status {
  if (
    /unsupported_country|country.*not supported|region.*not supported|not available in your (country|region)/i.test(
      text
    )
  ) {
    return 'restricted'
  }
  if (
    /invalid.*(api.key|token)|authentication_error|unauthorized|not logged in|\b401\b/i.test(text)
  ) {
    return 'auth'
  }
  if (/rate.limit|usage.limit|quota|credit balance|\b429\b/i.test(text)) {
    return 'quota'
  }
  if (
    /model.*(not found|not available|access|exist|invalid)|invalid model|not_found_error/i.test(
      text
    )
  ) {
    return 'model'
  }
  if (/overloaded|\b(500|502|503|504|529)\b/i.test(text)) {
    return 'service'
  }
  if (/timed? ?out|ETIMEDOUT/i.test(text)) {
    return 'timeout'
  }
  if (
    /EAI_AGAIN|ENOTFOUND|ECONN|fetch failed|network|certificate|proxy|connection error/i.test(text)
  ) {
    return 'network'
  }
  if (/ENOENT|command not found|unknown option|unknown command/i.test(text)) {
    return 'missing'
  }
  return 'unknown'
}

export function readClaudeStatus(
  output: { stdout: string; stderr: string; code: number | null; timedOut: boolean },
  chat: boolean
): Status {
  if (output.timedOut) {
    return 'timeout'
  }
  const { stdout, stderr, code } = output
  let data: unknown
  try {
    data = JSON.parse(stdout)
  } catch {
    return classify(`${stderr} ${stdout}`)
  }
  if (data && typeof data === 'object') {
    if (!chat && 'loggedIn' in data) {
      if (data.loggedIn === false) {
        return 'signedOut'
      }
      if (data.loggedIn === true && code === 0) {
        return 'signedIn'
      }
    }
    if (
      chat &&
      code === 0 &&
      'type' in data &&
      data.type === 'result' &&
      'subtype' in data &&
      data.subtype === 'success' &&
      'is_error' in data &&
      data.is_error === false &&
      'result' in data &&
      typeof data.result === 'string' &&
      data.result.trim() === 'TAVRO_OK'
    ) {
      return 'ready'
    }
    if ('result' in data && typeof data.result === 'string') {
      return classify(`${data.result} ${stderr}`)
    }
  }
  return classify(stderr)
}

async function probe(
  resolve: Resolve,
  model: ClaudeTestModel | undefined,
  signal: AbortSignal
): Promise<ClaudeReadiness> {
  const { command, prefixArgs, env } = await resolve(signal)
  signal.throwIfAborted()
  const cwd = await mkdtemp(join(tmpdir(), 'tavro-claude-check-'))
  try {
    const run = (args: string[], timeoutMs = CLI_TIMEOUT) =>
      runProcess({
        program: command,
        args: [...prefixArgs, ...args],
        env,
        cwd,
        signal,
        timeoutMs,
        maxOutputBytes: RESPONSE_LIMIT,
        killOnOutputLimit: true
      })
    const cli = await run(['--version'])
    if (cli.timedOut) {
      return { status: 'timeout' }
    }
    const version = /^(\d{1,4}\.\d{1,4}\.\d{1,6})\b/.exec(cli.stdout.trim())?.[1]
    if (cli.code !== 0 || !version) {
      return { status: 'missing' }
    }
    const auth = await run(['auth', 'status', '--json'])
    const status = readClaudeStatus(auth, false)
    if (!model || status !== 'signedIn') {
      return { version, status }
    }
    signal.throwIfAborted()
    const reply = await run(
      [
        ...claudeBackgroundArgs(),
        ...claudeTextGenerationToolArgs({ strictMcp: true, toolFree: true }),
        '--disable-slash-commands',
        '--no-session-persistence',
        '--setting-sources',
        'user',
        '--output-format',
        'json',
        '--model',
        model,
        '--system-prompt',
        'Return only the requested literal.',
        '--print',
        'Reply exactly TAVRO_OK'
      ],
      CHAT_TIMEOUT
    )
    return { version, status: readClaudeStatus(reply, true) }
  } finally {
    await rm(cwd, { recursive: true, force: true })
  }
}

export function createClaudeCheck(resolve: Resolve) {
  const pending = new Map<ClaudeTestModel | undefined, Promise<ClaudeReadiness>>()
  return (input: unknown): Promise<ClaudeReadiness> => {
    const model = CLAUDE_TEST_MODELS.find((value) => value === input)
    if (input !== undefined && !model) {
      throw new Error('Invalid Claude test model')
    }
    const active = pending.get(model)
    if (active) {
      return active
    }
    if (model && [...pending.keys()].some(Boolean)) {
      return Promise.resolve({ status: 'unknown' })
    }
    const signal = AbortSignal.timeout(3 * CLI_TIMEOUT + (model ? CHAT_TIMEOUT : 0))
    const result = Promise.race([
      probe(resolve, model, signal),
      new Promise<ClaudeReadiness>((done) =>
        signal.addEventListener('abort', () => done({ status: 'timeout' }), { once: true })
      )
    ])
      .catch((error: unknown): ClaudeReadiness => ({
        status: signal.aborted ? 'timeout' : classify(String(error))
      }))
      .finally(() => pending.delete(model))
    pending.set(model, result)
    return result
  }
}
