import type { StructuredAgentSessionTurnContextPlan as Plan } from '../native-chat/agent-session-wire/structured-agent-session-turn-context'
import { mkdirSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { z } from 'zod'
import { writeFileAtomically } from '../filesystem/atomic-file-publication'
import { botTurnFingerprint as fingerprint, botMemoryKnown } from './bot-turn-memory-update'
import type { BotTurnGiven } from './bot-turn-given'
import type { TurnSectionsMemo } from './bot-active-work'

const receipt = z.lazy(() =>
  z.object({
    botId: z.string(),
    context: z.string().optional(),
    soul: z.string().nullable(),
    memory: z.string().nullable(),
    skills: z.string().nullable(),
    recentChats: z.string().nullable(),
    sections: z.array(z.object({ key: z.string(), text: z.string() }).nullable()).optional(),
    idle: z.array(z.tuple([z.number(), z.string()])).optional(),
    needsYou: z.string().optional()
  })
)

export class BotTurnReceipts {
  readonly sections: TurnSectionsMemo = new Map()
  readonly idleSaid = new Map<string, Map<number, string>>()
  readonly needsYouSaid = new Map<string, string>()
  private readonly contexts = new Map<string, string>()
  private readonly written = new Map<string, string>()
  constructor(private readonly root: () => string) {}
  private path(id: string) {
    return join(this.root(), `${fingerprint(id)}.json`)
  }
  stage(id: string, operationId: string, text: string) {
    mkdirSync(this.root(), { recursive: true, mode: 0o700 })
    writeFileAtomically(`${this.path(id)}.roll`, JSON.stringify({ operationId, text }), {
      mode: 0o600
    })
  }
  withSummary(sessionId: string, id: string | undefined, plan: Plan | null): Plan | null {
    const summary = id && this.pending(sessionId, id)
    if (!summary) {
      return plan
    }
    return {
      ...plan,
      text: [plan?.text, summary.text].filter(Boolean).join('\n\n'),
      given: (receipt) => {
        plan?.given(receipt)
        summary.given()
      }
    }
  }
  private pending(id: string, operationId: string) {
    const file = `${this.path(id)}.roll`
    try {
      const item = z
        .object({ operationId: z.string(), text: z.string() })
        .parse(JSON.parse(readFileSync(file, 'utf8')))
      return item.operationId === operationId
        ? { text: item.text, given: () => rmSync(file, { force: true }) }
        : null
    } catch (error) {
      if (error instanceof Error && 'code' in error && error.code === 'ENOENT') {
        return null
      }
      throw error
    }
  }
  // A failed reopen can produce a new provider context under the same Tavro id.
  forContext(id: string, entry: BotTurnGiven, context?: string | null) {
    if (!context) {
      return entry
    }
    const key = fingerprint(context)
    const previous = this.contexts.get(id)
    this.contexts.set(id, key)
    if (!previous || previous === key) {
      return entry
    }
    this.resetNotes(id)
    return { ...entry, memory: fingerprint(null), memoryText: null, recentChats: null }
  }
  private resetNotes(id: string) {
    this.sections.delete(id)
    this.idleSaid.delete(id)
    this.needsYouSaid.delete(id)
  }
  restore(id: string, entry: BotTurnGiven, memory: string | null, fresh: boolean): BotTurnGiven {
    this.resetNotes(id)
    this.written.delete(id)
    this.contexts.delete(id)
    if (fresh) {
      return entry
    }
    try {
      const data = receipt.parse(JSON.parse(readFileSync(this.path(id), 'utf8')))
      if (data.botId !== entry.botId) {
        return entry
      }
      if (data.context) {
        this.contexts.set(id, data.context)
      }
      if (data.sections) {
        this.sections.set(id, data.sections)
      }
      if (data.idle) {
        this.idleSaid.set(id, new Map(data.idle))
      }
      if (data.needsYou) {
        this.needsYouSaid.set(id, data.needsYou)
      }
      return {
        ...entry,
        soul: data.soul,
        skills: data.skills,
        memory: data.memory,
        memoryText: data.memory === fingerprint(memory) ? botMemoryKnown(null, memory) : null,
        recentChats: data.recentChats
      }
    } catch (error) {
      if (!(error instanceof Error && 'code' in error && error.code === 'ENOENT')) {
        console.warn('[bots] cannot restore turn receipt', error)
      }
      return entry
    }
  }
  save(id: string, { botId, soul, memory, skills, recentChats }: BotTurnGiven) {
    const idle = this.idleSaid.get(id)
    const text = JSON.stringify({
      botId,
      context: this.contexts.get(id),
      soul,
      memory,
      skills,
      recentChats,
      sections: this.sections.get(id)?.map((slot) => slot && { key: slot.key, text: slot.text }),
      idle: idle && [...idle],
      needsYou: this.needsYouSaid.get(id)
    })
    if (this.written.get(id) === text) {
      return
    }
    try {
      mkdirSync(this.root(), { recursive: true, mode: 0o700 })
      writeFileAtomically(this.path(id), text, { mode: 0o600 })
      this.written.set(id, text)
    } catch (error) {
      console.warn('[bots] cannot persist turn receipt', error)
    }
  }
}
