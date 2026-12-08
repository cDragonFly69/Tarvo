import { join } from 'node:path'
import { createHash } from 'node:crypto'
import { z } from 'zod'
import {
  AGENT_ENVIRONMENT_AGENTS,
  type AgentEnvironmentAgent
} from '../../shared/agent-environment/agent-environment-types'
import { isDefinitiveAbsence } from '../../shared/errors/definitive-filesystem-absence'
import { readNodeFileWithinLimit } from '../../shared/file-content/node-bounded-file-reader'
import { stageCredentialFile } from '../credentials/credential-file-io'
import { lazyZodSchema } from '../../shared/schema/lazy-zod-schema'
import { withFileTransactionLock } from '../filesystem/file-transaction-lock'
import {
  assertSystemEnvironmentStorage,
  readSystemEnvironmentHostIdentity,
  type SystemEnvironmentHostIdentity
} from './system-environment-journal'

const MAX_CACHE_BYTES = 64 * 1024
const cachedReport = lazyZodSchema(() => {
  const text = z.string().max(512)
  const value = z.union([text, z.array(text).max(100), z.null()])
  const failure = z.union([
    z.strictObject({ kind: z.literal('http'), status: z.number().int().min(100).max(599) }),
    z.strictObject({ kind: z.enum(['timeout', 'network', 'invalidResponse']) })
  ])
  const route = z.strictObject({
    kind: z.enum(['direct', 'proxy', 'unresolved']),
    endpoint: z.string().max(2048).optional()
  })
  return z.strictObject({
    version: z.literal(1),
    report: z.strictObject({
      id: z.uuid(),
      agent: z.enum(AGENT_ENVIRONMENT_AGENTS),
      checkedAt: z.number().int().nonnegative(),
      platform: text,
      configurable: z.boolean(),
      route,
      checks: z
        .array(
          z.strictObject({
            id: z.enum(['egress', 'location', 'timezone', 'region', 'language', 'connectivity']),
            status: z.enum(['ok', 'warning', 'unavailable']),
            actual: text.nullable(),
            expected: text.optional(),
            detail: text.optional(),
            failure: failure.optional(),
            mainland: z.boolean().optional(),
            regionRestricted: z.boolean().optional()
          })
        )
        .max(6),
      changes: z
        .array(
          z.strictObject({
            key: z.enum(['timezone', 'locale', 'languages']),
            before: value,
            after: value
          })
        )
        .max(3)
    }),
    network: z.strictObject({
      egress: z.strictObject({ ip: text, country: text, timezone: text, locale: text }).nullable(),
      egressFailure: failure.optional(),
      apiStatus: z.number().int().min(100).max(599).nullable(),
      apiFailure: failure.optional(),
      route,
      routeSignature: z.string().max(8192).nullable(),
      sameRoute: z.boolean()
    })
  })
})

export type CachedAgentEnvironment = z.infer<typeof cachedReport>
const cachedEnvelope = lazyZodSchema(() =>
  cachedReport.extend({ host: z.string().regex(/^[0-9a-f]{64}$/) })
)

export class AgentEnvironmentCache {
  constructor(
    private readonly directory: string,
    private readonly hostIdentity: SystemEnvironmentHostIdentity = readSystemEnvironmentHostIdentity
  ) {}

  path(agent: AgentEnvironmentAgent): string {
    return join(this.directory, `${agent}.json`)
  }

  async transact<T>(agent: AgentEnvironmentAgent, action: () => Promise<T>): Promise<T> {
    await assertSystemEnvironmentStorage(this.path(agent))
    return withFileTransactionLock(this.path(agent), async () => {
      await assertSystemEnvironmentStorage(this.path(agent))
      return action()
    })
  }

  async read(agent: AgentEnvironmentAgent): Promise<CachedAgentEnvironment | null> {
    await assertSystemEnvironmentStorage(this.path(agent))
    let raw: Buffer
    try {
      raw = (
        await readNodeFileWithinLimit(this.path(agent), MAX_CACHE_BYTES, { regularFileOnly: true })
      ).buffer
    } catch (error) {
      if (isDefinitiveAbsence(error)) {
        return null
      }
      throw new Error('The saved environment check could not be read. Run the check again.', {
        cause: error
      })
    }
    let value: unknown
    try {
      value = JSON.parse(raw.toString('utf8'))
    } catch {
      throw new Error('The saved environment check is invalid. Run the check again.')
    }
    const parsed = cachedEnvelope.safeParse(value)
    if (!parsed.success || parsed.data.report.agent !== agent) {
      throw new Error('The saved environment check is invalid. Run the check again.')
    }
    if (parsed.data.host !== (await this.hostFingerprint())) {
      throw new Error('The saved environment check belongs to another host. Run the check again.')
    }
    return {
      version: parsed.data.version,
      report: parsed.data.report,
      network: parsed.data.network
    }
  }

  async write(agent: AgentEnvironmentAgent, value: CachedAgentEnvironment): Promise<void> {
    await assertSystemEnvironmentStorage(this.path(agent))
    const envelope = { ...cachedReport.parse(value), host: await this.hostFingerprint() }
    const written = await stageCredentialFile(this.path(agent), JSON.stringify(envelope), {
      durable: true,
      createDirectory: true,
      requirePrivateWindowsFile: true
    })
    if (!written) {
      throw new Error('Could not securely save the environment check.')
    }
  }

  private async hostFingerprint(): Promise<string> {
    return createHash('sha256')
      .update(await this.hostIdentity())
      .digest('hex')
  }
}
