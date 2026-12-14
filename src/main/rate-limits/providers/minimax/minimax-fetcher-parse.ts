import type { ProviderRateLimits } from '../../../../shared/agent-usage/rate-limits/rate-limit-types'
import { logMiniMaxFetchFailure, type MiniMaxFetchResponse } from './minimax-request-context'
import { makeMiniMaxError, type MiniMaxModelList } from './minimax-fetcher-data'
import {
  parseMiniMaxUsagePayloadViaRust,
  redactMiniMaxSecretViaRust
} from '../../rust-quota-aggregation-client'

export type MiniMaxUsageResponse = {
  base_resp?: {
    status_code?: unknown
    status_msg?: unknown
  }
  model_remains?: {
    model_name?: unknown
    current_interval_remaining_percent?: unknown
    start_time?: unknown
    end_time?: unknown
    remains_time?: unknown
    current_weekly_remaining_percent?: unknown
    weekly_remains_time?: unknown
    weekly_boost_permille?: unknown
  }[]
}

function makeMiniMaxExpiredCredentialError(fetchResult: MiniMaxFetchResponse): ProviderRateLimits {
  const usesApiKey = fetchResult.transport === 'api-key'
  return makeMiniMaxError(
    `MiniMax ${usesApiKey ? 'API key' : 'session cookie'} expired. Replace it in Settings.`,
    'stale-token',
    usesApiKey ? 'api-key' : 'session-cookie'
  )
}

function handleMiniMaxHttpError(fetchResult: MiniMaxFetchResponse): ProviderRateLimits | null {
  const { response } = fetchResult
  if (response.status === 401 || response.status === 403) {
    logMiniMaxFetchFailure({
      transport: fetchResult.transport,
      responseStatus: response.status,
      cookieNames: fetchResult.cookieNames,
      requestHeaderNames: fetchResult.requestHeaderNames
    })
    return makeMiniMaxExpiredCredentialError(fetchResult)
  }
  if (!response.ok) {
    logMiniMaxFetchFailure({
      transport: fetchResult.transport,
      responseStatus: response.status,
      cookieNames: fetchResult.cookieNames,
      requestHeaderNames: fetchResult.requestHeaderNames
    })
    return makeMiniMaxError(`MiniMax usage fetch failed (${response.status})`, 'server')
  }
  return null
}

export async function parseMiniMaxUsageResponse(
  fetchResult: MiniMaxFetchResponse,
  models: MiniMaxModelList
): Promise<ProviderRateLimits> {
  const httpError = handleMiniMaxHttpError(fetchResult)
  if (httpError) {
    return httpError
  }
  let bodyText: string
  try {
    bodyText = await fetchResult.response.text()
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Invalid MiniMax usage response'
    return makeMiniMaxError(await redactMiniMaxSecretViaRust(message), 'parse')
  }
  const parsed = await parseMiniMaxUsagePayloadViaRust(
    bodyText,
    fetchResult.transport,
    models,
    Date.now()
  )
  if (
    parsed.status === 'error' &&
    (parsed.usageMetadata?.failureKind === 'stale-token' ||
      parsed.usageMetadata?.failureKind === 'usage-unavailable')
  ) {
    logMiniMaxFetchFailure({
      transport: fetchResult.transport,
      responseStatus: fetchResult.response.status,
      cookieNames: fetchResult.cookieNames,
      requestHeaderNames: fetchResult.requestHeaderNames
    })
  }
  return parsed
}
