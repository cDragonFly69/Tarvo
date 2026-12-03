import { readFile, readdir } from 'node:fs/promises'
import { join } from 'node:path'
import { runProcess } from '@tavro/process-host'

export type Usage = {
  input_tokens: number
  cached_input_tokens: number
  output_tokens: number
  reasoning_output_tokens: number
  total_tokens?: number
}
type Rollout = {
  type: string
  timestamp: string
  payload: {
    thread_id?: string
    turn_id?: string
    response_id?: string
    usage?: Usage
    cli_version?: string
    model_provider?: string
    originator?: string
    type?: string
    info?: { model_context_window?: number }
    message?: string
    replacement_history?: unknown[]
    output?: unknown
    model?: string
    effort?: string
  }
}
type CliEvent = {
  type: string
  thread_id?: string
  usage?: Usage
  item?: { type: string; text?: string; command?: string }
  message?: string
  error?: { message?: string }
}
export type RuntimeStage = {
  label: string
  threadId: string
  rollout: string
  startedAt: string
  finishedAt: string
  elapsedMs: number
  code: number | null
  timedOut: boolean
  answer: string
  usage?: Usage
  toolCommands: string[]
  toolItems: string[]
  packetsObserved: number[]
  errors: string[]
  requests: { responseId: string; usage: Usage }[]
  compactions: { timestamp: string; messageChars: number; replacementItems: number }[]
  runtime: {
    version?: string
    provider?: string
    originator?: string
    contextWindow?: number
    model?: string
    effort?: string
  }
}
export type NativeRuntime = {
  binary: string
  taskHome: string
  cwd: string
  env: NodeJS.ProcessEnv
  config: string[]
  redact: (text: string) => string
}

export async function runNativeTurn(
  runtime: NativeRuntime,
  input: { label: string; prompt: string; effort: string; parent?: string; autoLimit?: number }
): Promise<RuntimeStage> {
  const config = [
    ...runtime.config,
    `model_reasoning_effort=${JSON.stringify(input.effort)}`,
    ...(input.autoLimit === undefined ? [] : [`model_auto_compact_token_limit=${input.autoLimit}`])
  ]
  const args = [
    ...config.flatMap((c) => ['-c', c]),
    'exec',
    ...(input.parent ? ['fork', input.parent] : ['--sandbox', 'read-only']),
    '--json',
    '--skip-git-repo-check',
    '--ignore-user-config',
    '-'
  ]
  const startedAt = new Date().toISOString()
  const result = await runProcess({
    program: runtime.binary,
    args,
    cwd: runtime.cwd,
    env: runtime.env,
    input: input.prompt,
    timeoutMs: 300000,
    maxOutputBytes: 4 * 1024 * 1024,
    killOnOutputLimit: true,
    detached: true,
    terminationBarrier: 'wait-for-posix-group'
  })
  const finishedAt = new Date().toISOString()
  const events: CliEvent[] = result.stdout
    .trim()
    .split('\n')
    .filter(Boolean)
    .map((line) => JSON.parse(line))
  const threadId = events.find((e) => e.type === 'thread.started')?.thread_id
  if (!threadId || result.outputTruncated) {
    throw new Error(
      runtime.redact(
        `Native CLI did not provide a complete thread: exit=${result.code}; ${result.stderr.slice(-600)}; ${result.stdout.slice(-600)}`
      )
    )
  }
  const paths = (await readdir(join(runtime.taskHome, 'sessions'), { recursive: true })).filter(
    (p) => p.endsWith(`${threadId}.jsonl`)
  )
  if (paths.length !== 1) {
    throw new Error('Expected exactly one isolated rollout for the native thread')
  }
  const rollout = join(runtime.taskHome, 'sessions', paths[0]!)
  const rows: Rollout[] = (await readFile(rollout, 'utf8'))
    .trim()
    .split('\n')
    .map((line) => JSON.parse(line))
  const requests = new Map<string, { responseId: string; usage: Usage }>()
  for (const row of rows) {
    const p = row.payload
    if (row.type === 'token_usage_record' && p.thread_id === threadId && p.response_id && p.usage) {
      requests.set(p.response_id, { responseId: p.response_id, usage: p.usage })
    }
  }
  const meta = rows.find((r) => r.type === 'session_meta')?.payload
  const context = rows.findLast((r) => r.type === 'turn_context')?.payload
  const toolOutputs = rows
    .filter((r) => r.type === 'response_item' && r.payload.output !== undefined)
    .map((r) => JSON.stringify(r.payload.output))
    .join('\n')
  const stage: RuntimeStage = {
    label: input.label,
    threadId,
    rollout,
    startedAt,
    finishedAt,
    elapsedMs: Date.parse(finishedAt) - Date.parse(startedAt),
    code: result.code,
    timedOut: result.timedOut,
    answer: events
      .filter((e) => e.type === 'item.completed' && e.item?.type === 'agent_message')
      .map((e) => e.item!.text ?? '')
      .join('\n'),
    usage: events.findLast((e) => e.type === 'turn.completed')?.usage,
    toolCommands: events
      .filter((e) => e.type === 'item.completed' && e.item?.type === 'command_execution')
      .map((e) => e.item!.command ?? ''),
    toolItems: events
      .filter(
        (e) =>
          e.type === 'item.completed' &&
          ['command_execution', 'mcp_tool_call', 'collab_tool_call', 'web_search'].includes(
            e.item?.type ?? ''
          )
      )
      .map((e) => e.item!.type),
    packetsObserved: [1, 2, 3].filter((i) => toolOutputs.includes(`End of packet ${i}.`)),
    errors: events
      .filter((e) => e.type === 'error' || e.type === 'turn.failed')
      .map((e) => runtime.redact(e.message ?? e.error?.message ?? e.type)),
    requests: [...requests.values()],
    compactions: rows
      .filter((r) => r.type === 'compacted' && r.timestamp >= startedAt)
      .map((r) => ({
        timestamp: r.timestamp,
        messageChars: r.payload.message?.length ?? 0,
        replacementItems: r.payload.replacement_history?.length ?? 0
      })),
    runtime: {
      version: meta?.cli_version,
      provider: meta?.model_provider,
      originator: meta?.originator,
      model: context?.model,
      effort: context?.effort,
      contextWindow: rows.findLast(
        (r) => r.type === 'event_msg' && r.payload.type === 'token_count'
      )?.payload.info?.model_context_window
    }
  }
  if (
    result.code !== 0 ||
    result.timedOut ||
    events.some((e) => e.type === 'turn.failed') ||
    !events.some((e) => e.type === 'turn.completed')
  ) {
    throw new Error(runtime.redact(`Native turn failed: ${JSON.stringify(stage)}`))
  }
  return stage
}
