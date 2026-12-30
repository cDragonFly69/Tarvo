import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { it, expect, vi, afterEach } from 'vitest'
import {
  acpLaunchInstructions,
  deliverAntigravityInstructions
} from '../acp/launch/acp-instructions'
import { acpOpeningInstructions, acpSessionStartMeta } from '../acp/launch/acp-session-meta'
import { claudeBotSessionOptions } from '../claude/structured/launch/claude-bot-session-options'
import { SessionMcpTools } from '../mcp-servers/session-mcp-tools'
import { buildBotPreamble, readBotPreamble } from './bot-preamble'
import { localBotHomeFilesystem } from './bot-home'
import { BotTurnReceipts } from './bot-turn-receipts'
import { createBotTurnContext } from './bot-turn-context'
import { HELD_BOT_RULES, TAKEN } from './bot-turn-rules.test-fixture'
import { botRulesKey, botLaunchedTurnRules, withBotRulesUpdate } from './bot-turn-rules-update'
import { botMailWindow } from './bot-mail-window'
import { passiveItemClose } from './bot-items-mail-text'
import { BotHomeWatermark } from './bot-home-compaction'
import { tidyRetryAllowed } from './bot-memory-tidy-up-failures'
import { TIDY_UP_RUN_LIMIT_MS, tidyNowRefusal } from './bot-memory-tidy-up'
import { watchBackgroundRun } from './bot-background-run'
import { BOT_ITEM_MAIL_SENDER } from '../../shared/bots/bot-item-note-runs'

const bot = { name: 'Scout', agent: 'antigravity' as const, soul: 'test' }
const folders: string[] = []
function folder() {
  const path = mkdtempSync(join(tmpdir(), 'bot-budget-'))
  folders.push(path)
  return path
}
afterEach(() => {
  vi.useRealTimers()
  for (const path of folders.splice(0)) {
    rmSync(path, { recursive: true, force: true })
  }
})

it('keeps memory edits out of launch instructions and appends only on new provider contexts', async () => {
  const cwd = folder()
  const read = () => readBotPreamble(localBotHomeFilesystem, bot, cwd)
  const first = await read()
  writeFileSync(join(cwd, 'MEMORY.md'), 'private fact')
  expect(await read()).toBe(first)
  const launch = await acpLaunchInstructions(
    { agent: 'antigravity', instructions: deliverAntigravityInstructions },
    cwd,
    { cwd, sessionId: 'home', env: {}, text: first }
  )
  expect(acpSessionStartMeta({}, acpOpeningInstructions(launch!, false))).toEqual({
    _meta: { antigravity: { systemPrompt: { append: first } } }
  })
  expect(acpSessionStartMeta({}, acpOpeningInstructions(launch!, true))).toEqual({})
  const claude = (resumesTranscript: boolean) =>
    claudeBotSessionOptions({ instructions: read }, [], SessionMcpTools.none, {
      mcpConfig: false,
      resumesTranscript
    })
  expect((await claude(false)).systemPrompt).toMatchObject({ append: first })
  expect((await claude(true)).systemPrompt).toBeUndefined()
})

it('selects only connected services while retaining local delegation and owner controls', () => {
  const base = buildBotPreamble(bot)
  expect(base).toContain('bot connectors --offer google')
  expect(base.length).toBeLessThan(6000)
  for (const part of [
    'NO_REPLY',
    '--expected-version',
    'dispatch:<id>',
    'bot connectors',
    '## SOUL.md'
  ]) {
    expect(base).toContain(part)
  }
  for (const name of ['Slack', 'Linear', 'GitHub', 'Composio']) {
    expect(base).not.toContain(name)
    expect(buildBotPreamble({ ...bot, connections: { [name.toLowerCase()]: true } })).toContain(
      name
    )
  }
})

it('ignores release copy edits and replaces an old protocol with a short receipt-backed update', () => {
  const edit = { name: 'Scout', block: 'different' }
  expect(botRulesKey(edit)).toBe(HELD_BOT_RULES.recorded)
  let known = botLaunchedTurnRules({ ...HELD_BOT_RULES, delivered: false, recorded: 'old' })
  const plan = () =>
    withBotRulesUpdate(known, undefined, null, (next) => {
      known = next
    })
  expect(plan()?.text).toContain('rules update')
  expect(plan()!.text.length).toBeLessThan(500)
  plan()?.given(TAKEN)
  expect(plan()).toBeNull()
})

it('restores confirmed memory and reminder receipts after restart and keeps event turns quiet', async () => {
  const path = folder()
  const file = join(path, 'MEMORY.md')
  writeFileSync(file, '- 2026-12-25 alpha')
  const launch = async (fresh: boolean) => {
    const receipts = new BotTurnReceipts(() => path)
    await receipts.load('home')
    const context = createBotTurnContext(
      localBotHomeFilesystem,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      async () => ({ text: 'activity', key: 'v1' }),
      async () => ({ text: 'nag', given: () => {} }),
      undefined,
      receipts
    )
    context.launched(
      'home',
      'bot',
      path,
      { memory: readFileSync(file, 'utf8'), soul: null },
      fresh,
      {
        ...HELD_BOT_RULES,
        delivered: fresh,
        recorded: fresh ? null : HELD_BOT_RULES.recorded
      }
    )
    return {
      receipts,
      event: (key = 'original') =>
        context.launchUpdate!('home', undefined, { clientMessageId: 'm', context: key }),
      owner: () => context.plan('home', { kind: 'message', role: 'user', blocks: [] })
    }
  }
  const initial = await launch(true)
  expect((await initial.event())?.text).not.toContain('nag')
  expect((await initial.event())?.text).toContain('alpha')
  initial.receipts.sections.set('home', [{ key: 'work', text: 'task' }])
  initial.receipts.needsYouSaid.set('home', 'ask')
  initial.receipts.idleSaid.set('home', new Map([[1, 'idle']]))
  ;(await initial.owner())?.given(TAKEN)
  await initial.receipts.settled()
  const again = await launch(false)
  expect(await again.event()).toBeNull()
  expect((await again.owner())?.text).toBe('nag')
  expect(again.receipts.sections.get('home')?.[0]?.key).toBe('work')
  expect(again.receipts.needsYouSaid.get('home')).toBe('ask')
  expect(again.receipts.idleSaid.get('home')?.get(1)).toBe('idle')
  writeFileSync(file, '- 2026-12-25 alpha\n- 2026-12-26 beta')
  const changed = await again.event()
  expect(changed?.text).toContain('beta')
  expect(changed?.text).not.toContain('alpha')
  changed?.given(TAKEN)
  expect(await again.event()).toBeNull()
  expect((await again.event('replacement'))?.text).toContain('alpha')
})

it('holds a burst in one mailbox window but never defers a question', () => {
  vi.useFakeTimers()
  const wakes: string[] = []
  const hold = botMailWindow((id) => wakes.push(id))
  const row = {
    from_handle: 'worker',
    created_at: new Date().toISOString(),
    type: 'worker_done' as const
  }
  const batch = [
    row,
    { ...row, type: 'escalation' as const },
    { ...row, from_handle: BOT_ITEM_MAIL_SENDER, type: 'status' as const }
  ]
  hold('deleted', [row])
  hold.cancel('deleted')
  hold('shutdown', [row])
  hold.dispose()
  expect(vi.getTimerCount()).toBe(0)
  expect(hold('home', [row])).toBe(true)
  expect(hold('home', batch)).toBe(true)
  expect(hold('home', [{ ...row, type: 'question' }])).toBe(false)
  vi.advanceTimersByTime(15000)
  expect(wakes).toEqual(['home'])
  expect(hold('home', batch)).toBe(false)
})

it('keeps answers and comments actionable even alongside a closure', () => {
  const closed = { event: { kind: 'status', data: { from: 'planned', to: 'done' } } }
  for (const data of [
    { from: 'planned', to: 'canceled', note: 'stop' },
    { from: 'waiting', to: 'canceled' },
    { from: 'working', to: 'done' },
    { from: 'needs_you', to: 'done' },
    { from: 'planned', to: 'done', note: 'review' }
  ]) {
    expect(passiveItemClose([{ event: { kind: 'status', data } }])).toBe(false)
  }
  expect(
    passiveItemClose([
      { event: { kind: 'status', data: { from: 'waiting', to: 'done', note: ' ' } } }
    ])
  ).toBe(true)
  expect(passiveItemClose([closed])).toBe(true)
  expect(passiveItemClose([closed, { event: { kind: 'commented', data: {} } }])).toBe(false)
  expect(
    passiveItemClose([
      { event: { kind: 'status', data: { from: 'planned', to: 'done', cause: 'answer' } } }
    ])
  ).toBe(false)
})

it('compacts idle homes only once above the watermark until cooldown expires', async () => {
  const watch = new BotHomeWatermark()
  let runs = 0
  const attempt = (tokens: number, idle: boolean, time = 0) =>
    watch.check(
      'home',
      tokens,
      async () => idle,
      async () => {
        runs++
      },
      time
    )
  await attempt(119999, true)
  await attempt(120000, false)
  expect(runs).toBe(0)
  await Promise.all([attempt(120000, true), attempt(120001, true)])
  await attempt(130000, true, 100)
  expect(runs).toBe(1)
  await attempt(130000, true, 1800000)
  expect(runs).toBe(2)
})

it('hands a staged summary only to the committed replacement and consumes it on delivery', async () => {
  const path = folder()
  await new BotTurnReceipts(() => path).stage('home', 'new', 'context')
  const receipts = new BotTurnReceipts(() => path)
  expect(await receipts.withSummary('home', 'old', null)).toBeNull()
  expect((await receipts.withSummary('home', 'new', null))?.text).toBe('context')
  ;(await receipts.withSummary('home', 'new', null))?.given(TAKEN)
  expect(await receipts.withSummary('home', 'new', null)).toBeNull()
})

it('caps stalled tidy runs and backs off through restarts while permitting manual runs', async () => {
  vi.useFakeTimers()
  const watch = watchBackgroundRun(
    {
      settled: () => true,
      checkFullWake: async () => true,
      suspends: () => 0,
      epoch: () => 0,
      awakeNow: Date.now,
      wallNow: Date.now,
      holdAwake: () => () => {}
    },
    'tidy'
  )
  const result = watch.limit(new Promise<never>(() => {}), TIDY_UP_RUN_LIMIT_MS)
  await vi.advanceTimersByTimeAsync(180000)
  expect(await result).toBe('timed_out')
  watch.end()
  const run = {
    sessionId: 'tidy',
    startedAt: 0,
    endedAt: 1,
    error: 'timeout',
    asleep: true as const
  }
  expect(tidyRetryAllowed({ runs: [run] }, {}, 100)).toBe(false)
  expect(tidyRetryAllowed({ runs: [run] }, {}, 86400001)).toBe(true)
  expect(tidyRetryAllowed({ runs: [run, run, run] }, {}, 864000000)).toBe(false)
  expect(
    tidyNowRefusal({ agent: 'antigravity', paused: false }, { busy: false, running: false })
  ).toBeNull()
})
