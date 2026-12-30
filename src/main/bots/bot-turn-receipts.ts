import type { StructuredAgentSessionTurnContextPlan as Plan } from '../native-chat/agent-session-wire/structured-agent-session-turn-context'
import { mkdir, readdir, readFile, rm, stat } from 'node:fs/promises'
import { join } from 'node:path'
import { z } from 'zod'
import { durableWriteTempPath, writeFileDurable } from '../filesystem/durable-file-write'
import { botTurnFingerprint as fingerprint, botMemoryKnown } from './bot-turn-memory-update'
import type { BotTurnGiven } from './bot-turn-given'
import type { BotActiveWorkSection } from './bot-active-work'
import { BoundedMap } from '../../shared/collections/bounded-map'

const limit = { maxEntries: 128 }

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

const isMissing = (error: unknown): boolean =>
  error instanceof Error && 'code' in error && error.code === 'ENOENT'

export class BotTurnReceipts {
  readonly sections = new BoundedMap<string, (BotActiveWorkSection | null)[]>(limit)
  readonly idleSaid = new BoundedMap<string, Map<number, string>>(limit)
  readonly needsYouSaid = new BoundedMap<string, string>(limit)
  private readonly contexts = new BoundedMap<string, string>(limit)
  private readonly written = new BoundedMap<string, string>(limit)
  /** Each session's receipt as last saved or loaded, which `restore` reads without waiting. */
  private readonly latest = new BoundedMap<string, string>(limit)
  private readonly unsaved = new Map<string, string>()
  // One file step at a time, in the order asked: a removal never overtakes the write before it.
  private files: Promise<unknown> = Promise.resolve()
  constructor(private readonly root: () => string) {}
  private inOrder<T>(step: () => Promise<T>): Promise<T> {
    const run = this.files.then(step, step)
    this.files = run.catch(() => {})
    return run
  }
  async settled(): Promise<void> {
    await this.files
  }
  /** Reads a session's receipt off this thread; a launch awaits it before `restore`. */
  async load(id: string): Promise<void> {
    if (this.latest.has(id)) {
      return
    }
    try {
      const text = await this.inOrder(() => readFile(this.path(id), 'utf8'))
      if (!this.latest.has(id)) {
        this.latest.set(id, text)
      }
    } catch (error) {
      if (!isMissing(error)) {
        console.warn('[bots] cannot restore turn receipt', error)
      }
    }
  }
  private path(id: string) {
    return join(this.root(), `${fingerprint(id)}.json`)
  }
  forgetSession(id: string) {
    this.resetNotes(id)
    this.contexts.delete(id)
    this.written.delete(id)
    this.latest.delete(id)
    this.unsaved.delete(id)
    void this.inOrder(async () => {
      const path = this.path(id)
      await rm(path, { force: true })
      await rm(`${path}.roll`, { force: true })
    }).catch((error: unknown) => console.warn('[bots] cannot remove turn receipt', error))
  }
  private async prune(current: string) {
    const root = this.root()
    const paths = (await readdir(root, { withFileTypes: true }))
      .filter((file) => file.isFile() && /^[a-f0-9]{64}\.json$/.test(file.name))
      .map((file) => join(root, file.name))
      .filter((path) => path !== current)
    if (paths.length < limit.maxEntries) {
      return
    }
    const oldest = await Promise.all(
      paths.map(async (path) => ({ path, time: (await stat(path)).mtimeMs }))
    )
    oldest.sort((a, b) => a.time - b.time)
    for (const file of oldest.slice(0, paths.length - limit.maxEntries + 1)) {
      await rm(file.path, { force: true })
      for (const id of this.written.keys()) {
        if (this.path(id) === file.path) {
          this.written.delete(id)
        }
      }
    }
  }
  private async write(path: string, text: string) {
    await mkdir(this.root(), { recursive: true, mode: 0o700 })
    await writeFileDurable(durableWriteTempPath(path), path, text, 0o600)
  }
  stage(id: string, operationId: string, text: string): Promise<void> {
    return this.inOrder(() =>
      this.write(`${this.path(id)}.roll`, JSON.stringify({ operationId, text }))
    )
  }
  async withSummary(
    sessionId: string,
    id: string | undefined,
    plan: Plan | null
  ): Promise<Plan | null> {
    const summary = id && (await this.pending(sessionId, id))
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
  private async pending(id: string, operationId: string) {
    const file = `${this.path(id)}.roll`
    try {
      const item = z
        .object({ operationId: z.string(), text: z.string() })
        .parse(JSON.parse(await this.inOrder(() => readFile(file, 'utf8'))))
      return item.operationId === operationId
        ? {
            text: item.text,
            given: () =>
              void this.inOrder(() => rm(file, { force: true })).catch((error: unknown) =>
                console.warn('[bots] cannot clear a delivered context summary', error)
              )
          }
        : null
    } catch (error) {
      if (isMissing(error)) {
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
    const saved = this.latest.get(id)
    if (saved === undefined) {
      return entry
    }
    try {
      const data = receipt.parse(JSON.parse(saved))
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
      console.warn('[bots] cannot restore turn receipt', error)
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
    this.latest.set(id, text)
    if (this.written.get(id) === text) {
      return
    }
    this.written.set(id, text)
    const queued = this.unsaved.has(id)
    this.unsaved.set(id, text)
    if (queued) {
      return
    }
    void this.inOrder(async () => {
      const newest = this.unsaved.get(id)
      this.unsaved.delete(id)
      if (newest !== undefined) {
        await this.write(this.path(id), newest)
        await this.prune(this.path(id))
      }
    }).catch((error: unknown) => {
      this.written.delete(id)
      console.warn('[bots] cannot persist turn receipt', error)
    })
  }
}
