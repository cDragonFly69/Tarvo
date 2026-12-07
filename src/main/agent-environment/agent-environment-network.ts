import { isIP } from 'node:net'
import { z } from 'zod'
import type {
  AgentEnvironmentAgent,
  AgentEnvironmentProbeFailure
} from '../../shared/agent-environment/agent-environment-types'
import { waitForPromiseWithSignal } from '../../shared/concurrency/abort-signal-reason'
import { readFetchResponseJsonWithinLimit } from '../../shared/network/fetch-response-body'
import { cancelUnreadResponseBody } from '../lib/unread-response-body'
import { getMainHttpClient, type MainHttpClient, type MainHttpRoute } from '../network/http-client'

export const AGENT_ENVIRONMENT_GEO_URL = 'https://ipapi.co/json/'
const OFFICIAL_API_URLS: Record<AgentEnvironmentAgent, string> = {
  claude: 'https://api.anthropic.com/v1/models',
  codex: 'https://api.openai.com/v1/models',
  gemini: 'https://generativelanguage.googleapis.com/v1beta/models'
}
const NETWORK_TIMEOUT_MS = 15_000
const MAX_GEO_RESPONSE_BYTES = 16 * 1024

export type AgentEnvironmentEgress = {
  ip: string
  country: string
  timezone: string
  locale: string
}

export type AgentEnvironmentNetwork = {
  egress: AgentEnvironmentEgress | null
  egressFailure?: AgentEnvironmentProbeFailure
  apiStatus: number | null
  apiFailure?: AgentEnvironmentProbeFailure
  route: MainHttpRoute
  routeSignature: string | null
  sameRoute: boolean
}

export function canonicalEnvironmentTimezone(value: string): string {
  if (value.length > 100 || !/^[A-Za-z0-9_+./-]+$/.test(value)) {
    throw new Error('Invalid timezone in the IP location response.')
  }
  return new Intl.DateTimeFormat('en', { timeZone: value }).resolvedOptions().timeZone
}

export function parseAgentEnvironmentEgress(value: unknown): AgentEnvironmentEgress {
  const parsed = z
    .object({
      ip: z
        .string()
        .max(45)
        .refine((value) => isIP(value) !== 0),
      country_code: z.string().regex(/^[A-Z]{2}$/),
      timezone: z.string().min(1).max(100),
      languages: z.string().min(2).max(512)
    })
    .parse(value)
  const language = parsed.languages.split(',')[0]!.trim()
  if (!/^[A-Za-z]{2,8}(?:-[A-Za-z0-9]{2,8})*$/.test(language)) {
    throw new Error('Invalid language in the IP location response.')
  }
  return {
    ip: parsed.ip,
    country: parsed.country_code,
    timezone: canonicalEnvironmentTimezone(parsed.timezone),
    locale: new Intl.Locale(language, { region: parsed.country_code }).toString()
  }
}

async function resolveRoutes(
  agent: AgentEnvironmentAgent,
  client: MainHttpClient
): Promise<{ geo: MainHttpRoute; api: MainHttpRoute }> {
  if (!client.resolveRoute) {
    return {
      geo: { kind: 'unresolved' },
      api: { kind: 'unresolved' }
    }
  }
  const source = agent === 'claude' ? 'claude' : 'app'
  const signal = AbortSignal.timeout(NETWORK_TIMEOUT_MS)
  const [geo, api] = await waitForPromiseWithSignal(
    Promise.all([
      client.resolveRoute(AGENT_ENVIRONMENT_GEO_URL, source),
      client.resolveRoute(OFFICIAL_API_URLS[agent], source)
    ]),
    signal
  )
  return { geo, api }
}

export async function agentEnvironmentRouteSignature(
  agent: AgentEnvironmentAgent,
  client: MainHttpClient = getMainHttpClient()
): Promise<string> {
  return JSON.stringify(await resolveRoutes(agent, client))
}

function anonymousFetch(agent: AgentEnvironmentAgent, client: MainHttpClient, url: string) {
  const request = agent === 'claude' && client.fetchClaude ? client.fetchClaude : client.fetch
  return request.call(client, url, {
    method: 'GET',
    credentials: 'omit',
    redirect: 'error',
    cache: 'no-store',
    headers: { accept: 'application/json' },
    signal: AbortSignal.timeout(NETWORK_TIMEOUT_MS)
  })
}

function probeFailure(reason: unknown, responseStatus?: number): AgentEnvironmentProbeFailure {
  if (responseStatus !== undefined && (responseStatus < 200 || responseStatus >= 300)) {
    return { kind: 'http', status: responseStatus }
  }
  if (reason instanceof Error && ['TimeoutError', 'AbortError'].includes(reason.name)) {
    return { kind: 'timeout' }
  }
  return { kind: responseStatus === undefined ? 'network' : 'invalidResponse' }
}

export async function checkAgentEnvironmentNetwork(
  agent: AgentEnvironmentAgent,
  client: MainHttpClient = getMainHttpClient()
): Promise<AgentEnvironmentNetwork> {
  const before = await resolveRoutes(agent, client)
  let geoStatus: number | undefined
  const [geo, api] = await Promise.allSettled([
    (async () => {
      const response = await anonymousFetch(agent, client, AGENT_ENVIRONMENT_GEO_URL)
      geoStatus = response.status
      if (!response.ok) {
        await cancelUnreadResponseBody(response)
        throw new Error(`IP location lookup returned HTTP ${response.status}.`)
      }
      return parseAgentEnvironmentEgress(
        await readFetchResponseJsonWithinLimit<unknown>(response, MAX_GEO_RESPONSE_BYTES)
      )
    })(),
    (async () => {
      const response = await anonymousFetch(agent, client, OFFICIAL_API_URLS[agent])
      await cancelUnreadResponseBody(response)
      return response.status
    })()
  ])
  const after = await resolveRoutes(agent, client)
  const stable = JSON.stringify(before) === JSON.stringify(after)
  return {
    egress: geo.status === 'fulfilled' ? geo.value : null,
    egressFailure: geo.status === 'rejected' ? probeFailure(geo.reason, geoStatus) : undefined,
    apiStatus: api.status === 'fulfilled' ? api.value : null,
    apiFailure: api.status === 'rejected' ? probeFailure(api.reason) : undefined,
    route: stable ? after.api : { kind: 'unresolved' },
    routeSignature: stable ? JSON.stringify(after) : null,
    sameRoute:
      stable &&
      after.api.kind !== 'unresolved' &&
      JSON.stringify(after.geo) === JSON.stringify(after.api)
  }
}
