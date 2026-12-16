// Adapted from Dravion apps/desktop-client/host/deepseek-translation.ts (Apache-2.0).
import { z } from 'zod'
import { lazyZodSchema } from '../../../shared/schema/lazy-zod-schema'
import type { MainHttpClient } from '../../network/http-client'
import type { TranslationProtocol } from '../../../shared/tavro-tools/chat-translation-contract'
import { readTranslationResponse } from './translation-response-reader'
import { TranslationTransportError } from './translation-transport-error'

const MAX_OUTPUT_TOKENS = 8_192
const FORBIDDEN_HEADERS = new Set([
  'connection',
  'content-length',
  'host',
  'keep-alive',
  'proxy-authenticate',
  'proxy-authorization',
  'proxy-connection',
  'te',
  'trailer',
  'transfer-encoding',
  'upgrade'
])
const HEADER_NAME = /^[A-Za-z0-9!#$%&'*+.^_|-]+$/
const keySchema = lazyZodSchema(() =>
  z
    .string()
    .trim()
    .min(1)
    .max(4096)
    .regex(/^[\x21-\x7e]+$/)
)

export type TranslationProviderConfig = {
  key: string
  baseUrl: string
  model: string
  protocol: TranslationProtocol
  bearer?: boolean
  customHeaders?: Record<string, string>
}
type ResolvedTranslationProvider = TranslationProviderConfig & { endpoint: string }

export function resolveTranslationEndpoint(baseUrl: string, protocol: TranslationProtocol): string {
  let base: URL
  try {
    base = new URL(baseUrl)
  } catch {
    throw new Error('API 基础地址无效。')
  }
  if (base.username || base.password || base.search || base.hash) {
    throw new Error('API 地址不能包含凭据、查询参数或片段。')
  }
  if (
    base.protocol !== 'https:' &&
    !(base.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(base.hostname))
  ) {
    throw new Error('远程 API 请使用 HTTPS。本机服务可以使用 HTTP。')
  }
  if (/\/(chat\/completions|responses|messages)\/?$/.test(base.pathname)) {
    throw new Error('请填写 API 基础地址。')
  }
  if (
    protocol === 'deepseek' &&
    (base.hostname !== 'api.deepseek.com' || base.protocol !== 'https:' || base.port)
  ) {
    throw new Error('DeepSeek 方式需要官方地址。')
  }
  const path =
    protocol === 'anthropic'
      ? /\/v\d+$/.test(base.pathname.replace(/\/$/, ''))
        ? '/messages'
        : '/v1/messages'
      : protocol === 'responses'
        ? '/responses'
        : '/chat/completions'
  return base.href.replace(/\/$/, '') + path
}

export function resolveTranslationProvider(
  config: TranslationProviderConfig
): ResolvedTranslationProvider {
  if (!keySchema.safeParse(config.key).success) {
    throw new Error('所选翻译 API 缺少有效密钥。')
  }
  return { ...config, endpoint: resolveTranslationEndpoint(config.baseUrl, config.protocol) }
}

function statusError(status: number) {
  const reason =
    status === 401
      ? '翻译 API 返回 HTTP 401，服务端拒绝了当前授权。请检查所选 API 配置中的密钥、接口地址和账号权限。'
      : status === 402
        ? '翻译 API 账号余额不足，请检查所选账号。'
        : status === 403
          ? '翻译 API 账号没有接口权限。'
          : status === 429
            ? '翻译 API 暂时限流，请稍后重试。'
            : `翻译 API 返回 HTTP ${status}，原文已保留。`
  return new TranslationTransportError(reason)
}

function buildHeaders(config: ResolvedTranslationProvider): Headers {
  const headers = new Headers()
  for (const [name, value] of Object.entries(config.customHeaders ?? {})) {
    if (
      !HEADER_NAME.test(name) ||
      !value ||
      value.length > 4096 ||
      /[\r\n]/.test(value) ||
      FORBIDDEN_HEADERS.has(name.toLowerCase())
    ) {
      continue
    }
    headers.set(name, value)
  }
  headers.set('Content-Type', 'application/json')
  headers.set('Accept', 'text/event-stream, application/json')
  if (config.protocol === 'anthropic') {
    headers.set(
      config.bearer ? 'Authorization' : 'x-api-key',
      config.bearer ? `Bearer ${config.key}` : config.key
    )
    headers.set('anthropic-version', '2023-06-01')
  } else {
    headers.set('Authorization', `Bearer ${config.key}`)
  }
  return headers
}

function buildBody(config: ResolvedTranslationProvider, prompt: string) {
  if (config.protocol === 'responses') {
    return {
      model: config.model,
      input: [{ role: 'user', content: prompt }],
      stream: true,
      max_output_tokens: MAX_OUTPUT_TOKENS,
      store: false
    }
  }
  return {
    model: config.model,
    messages: [{ role: 'user', content: prompt }],
    stream: true,
    max_tokens: MAX_OUTPUT_TOKENS,
    ...(config.protocol === 'deepseek'
      ? { thinking: { type: 'disabled' }, tool_choice: 'none' }
      : {})
  }
}

export async function translateWithProvider(
  send: MainHttpClient['fetch'],
  config: ResolvedTranslationProvider,
  prompt: string,
  signal: AbortSignal,
  snapshot: (text: string) => void
) {
  signal.throwIfAborted()
  let response: Response
  try {
    response = await send(config.endpoint, {
      method: 'POST',
      redirect: 'error',
      signal,
      headers: buildHeaders(config),
      body: JSON.stringify(buildBody(config, prompt))
    })
  } catch (cause) {
    if (signal.aborted) {
      throw signal.reason
    }
    const error = new TranslationTransportError('翻译 API 连接失败，请检查网络后重试。')
    error.cause = cause
    throw error
  }
  if (!response.ok) {
    await response.body?.cancel()
    throw statusError(response.status)
  }
  const reader = response.body?.getReader()
  if (!reader) {
    throw new TranslationTransportError('翻译 API 未返回响应内容，原文已保留。')
  }
  return readTranslationResponse({
    reader,
    protocol: config.protocol,
    key: config.key,
    signal,
    snapshot
  })
}
