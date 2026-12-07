/**
 * 复刻 Muyu main bundle 的 AI 接口匿名连通性探测（lmn / dmn / pmn / mmn / fmn / _pn）：
 * 五个官方接口，不带任何凭证；同时用响应 Date 头估计系统时钟偏差。
 */
import type {
  MuyuAiConnectivity,
  MuyuAiConnectivityId,
  MuyuAiEndpointProbe
} from '../../../shared/muyu/environment-check/environment-check-types'
import { classifyMuyuAiEndpointResponse } from '../../../shared/muyu/environment-check/evaluate-ai-connectivity'
import { anonymousFetch } from './http'

const PROBE_TIMEOUT_MS = 6_500
const MAX_BODY_BYTES = 2_048

type EndpointDefinition = {
  id: MuyuAiConnectivityId
  label: string
  host: string
  url: string
  method: 'GET' | 'POST'
  body?: string
}

export const MUYU_AI_ENDPOINTS: EndpointDefinition[] = [
  {
    id: 'claude',
    label: 'Claude',
    host: 'api.anthropic.com',
    url: 'https://api.anthropic.com/v1/models',
    method: 'GET'
  },
  {
    id: 'codex',
    label: 'Codex',
    host: 'api.openai.com',
    url: 'https://api.openai.com/v1/models',
    method: 'GET'
  },
  {
    id: 'antigravity',
    label: 'Antigravity',
    host: 'cloudcode-pa.googleapis.com',
    url: 'https://cloudcode-pa.googleapis.com/v1internal:loadCodeAssist',
    method: 'POST',
    body: '{}'
  },
  {
    id: 'grok',
    label: 'Grok',
    host: 'api.x.ai',
    url: 'https://api.x.ai/v1/models',
    method: 'GET'
  },
  {
    id: 'cursor',
    label: 'Cursor',
    host: 'api2.cursor.sh',
    url: 'https://api2.cursor.sh',
    method: 'GET'
  }
]

async function readBodySnippet(response: Response): Promise<string> {
  try {
    const text = await response.text()
    return text.slice(0, MAX_BODY_BYTES)
  } catch {
    await response.body?.cancel().catch(() => undefined)
    return ''
  }
}

async function probeEndpoint(definition: EndpointDefinition): Promise<{
  probe: MuyuAiEndpointProbe
  clockSkewMs: number | null
}> {
  const startedAt = Date.now()
  try {
    const headers: Record<string, string> = {
      accept: 'application/json, text/plain;q=0.8'
    }
    if (definition.body !== undefined) {
      headers['content-type'] = 'application/json'
    }
    const response = await anonymousFetch(
      definition.url,
      {
        method: definition.method,
        headers,
        body: definition.body,
        redirect: 'manual',
        signal: AbortSignal.timeout(PROBE_TIMEOUT_MS)
      },
      PROBE_TIMEOUT_MS
    )
    const finishedAt = Date.now()
    const latencyMs = Math.max(1, finishedAt - startedAt)
    const dateHeader = response.headers.get('date')
    const serverTime = dateHeader ? Date.parse(dateHeader) : Number.NaN
    const clockSkewMs = Number.isFinite(serverTime)
      ? Math.round(finishedAt - latencyMs / 2 - serverTime)
      : null
    const snippet = await readBodySnippet(response)
    return {
      probe: {
        id: definition.id,
        label: definition.label,
        host: definition.host,
        status: classifyMuyuAiEndpointResponse(response.status, snippet),
        latencyMs,
        httpStatus: response.status
      },
      clockSkewMs
    }
  } catch {
    return {
      probe: {
        id: definition.id,
        label: definition.label,
        host: definition.host,
        status: 'unreachable',
        latencyMs: null,
        httpStatus: null
      },
      clockSkewMs: null
    }
  }
}

function median(values: number[]): number | null {
  if (values.length === 0) {
    return null
  }
  const sorted = [...values].sort((a, b) => a - b)
  const middle = Math.floor(sorted.length / 2)
  return sorted.length % 2 === 1
    ? sorted[middle]!
    : Math.round((sorted[middle - 1]! + sorted[middle]!) / 2)
}

export async function probeAiConnectivity(input: {
  takeoverWithoutProxy: boolean
}): Promise<MuyuAiConnectivity> {
  if (input.takeoverWithoutProxy) {
    return {
      endpoints: MUYU_AI_ENDPOINTS.map((endpoint) => ({
        id: endpoint.id,
        label: endpoint.label,
        host: endpoint.host,
        status: 'unreachable' as const,
        latencyMs: null,
        httpStatus: null
      })),
      clockSkewMs: null
    }
  }
  const results = await Promise.all(MUYU_AI_ENDPOINTS.map((endpoint) => probeEndpoint(endpoint)))
  const skews = results
    .map((result) => result.clockSkewMs)
    .filter((value): value is number => value !== null)
  return {
    endpoints: results.map((result) => result.probe),
    clockSkewMs: median(skews)
  }
}
