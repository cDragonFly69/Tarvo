import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync, utimesSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { tmpdir } from 'node:os'
import { it, expect } from 'vitest'
import { BotTurnReceipts } from './bot-turn-receipts'
import { launchedBotTurnGiven } from './bot-turn-given'
import { HELD_BOT_RULES } from './bot-turn-rules.test-fixture'
import { botTurnFingerprint } from './bot-turn-memory-update'
import { botToolsPath } from './bot-tools-path'
import { hasComposioTool } from './bot-structured-session-wiring'

it('bounds session memos and disk receipts and removes pending summaries on forget', async ({
  onTestFinished
}) => {
  const folder = mkdtempSync(join(tmpdir(), 'turn-receipts-'))
  onTestFinished(() => rmSync(folder, { recursive: true, force: true }))
  const entry = launchedBotTurnGiven({
    botId: 'bot',
    folder,
    files: { memory: null, soul: null },
    delivered: true,
    memoryRecord: 0,
    skillProjects: null,
    tavroRules: HELD_BOT_RULES
  })
  const receipts = new BotTurnReceipts(() => folder)
  const file = (id: string) => `${botTurnFingerprint(id)}.json`
  for (let i = 0; i < 129; i++) {
    const id = String(i)
    receipts.sections.set(id, [])
    receipts.idleSaid.set(id, new Map())
    receipts.needsYouSaid.set(id, 'ask')
    receipts.forContext(id, entry, 'provider')
    receipts.save(id, entry)
    if (i === 1) {
      await receipts.settled()
      utimesSync(join(folder, file(id)), 1, 1)
    }
  }
  await receipts.settled()
  expect(readdirSync(folder)).toHaveLength(128)
  expect(readdirSync(folder)).not.toContain(file('1'))
  await receipts.stage('128', 'roll', 'pending')
  receipts.save('128', { ...entry, soul: 'changed' })
  receipts.forgetSession('128')
  await receipts.settled()
  for (const memo of [receipts.sections, receipts.idleSaid, receipts.needsYouSaid]) {
    expect(memo.size).toBe(127)
    expect(memo.has('0')).toBe(false)
    expect(memo.has('128')).toBe(false)
  }
  expect(readdirSync(folder)).toHaveLength(127)
  expect(readdirSync(folder)).not.toContain(file('128'))
  expect(await receipts.withSummary('128', 'roll', null)).toBeNull()
})

it('keeps launch instructions available with malformed bot tools', async ({ onTestFinished }) => {
  const folder = mkdtempSync(join(tmpdir(), 'bot-tools-'))
  onTestFinished(() => rmSync(folder, { recursive: true, force: true }))
  const file = botToolsPath(folder)
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(file, '{')
  expect(await hasComposioTool(folder)).toBe(false)
})
