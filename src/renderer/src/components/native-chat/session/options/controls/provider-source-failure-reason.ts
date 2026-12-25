import type { Translate } from '@/i18n/use-translate'
import { translate } from '@/i18n/i18n'
import type { ProviderRateLimits } from '../../../../../../../shared/agent-usage/rate-limits/rate-limit-types'
import { isRateLimitRefreshFailedWithoutQuota } from './provider-source-account-quota'

export type ProviderSourceFailureSummary = {
  reason: string
  action: 'reauth' | 'retry'
}

const FAILURE_BY_KIND: Readonly<
  Record<string, { key: string; fallback: string; action: 'reauth' | 'retry' }>
> = {
  'missing-credentials': {
    key: 'modelRoute.failureNeedsAuth',
    fallback: '登录凭证已失效，需重新认证',
    action: 'reauth'
  },
  'stale-token': {
    key: 'modelRoute.failureNeedsAuth',
    fallback: '登录凭证已失效，需重新认证',
    action: 'reauth'
  },
  'refreshable-credentials-without-token': {
    key: 'modelRoute.failureNeedsAuth',
    fallback: '登录凭证已失效，需重新认证',
    action: 'reauth'
  },
  'delegated-refresh-required': {
    key: 'modelRoute.failureNeedsAuth',
    fallback: '登录凭证已失效，需重新认证',
    action: 'reauth'
  },
  'missing-scope': {
    key: 'modelRoute.failureNeedsAuth',
    fallback: '登录凭证已失效，需重新认证',
    action: 'reauth'
  },
  'no-subscription': {
    key: 'modelRoute.failureNoSubscription',
    fallback: '当前账号无有效订阅权限',
    action: 'reauth'
  },
  'keychain-unavailable': {
    key: 'modelRoute.failureKeychain',
    fallback: '系统钥匙串不可用，请解锁后重试',
    action: 'retry'
  },
  network: {
    key: 'modelRoute.failureNetwork',
    fallback: '配额接口超时，请检查代理后重试',
    action: 'retry'
  },
  'rate-limited': {
    key: 'modelRoute.failureRateLimited',
    fallback: '配额查询频率受限，稍后重试',
    action: 'retry'
  },
  server: {
    key: 'modelRoute.failureServer',
    fallback: '配额服务暂时不可用，点击重试',
    action: 'retry'
  },
  'cli-unavailable': {
    key: 'modelRoute.failureCliUnavailable',
    fallback: '未检测到本地 CLI，请先安装',
    action: 'reauth'
  }
}

const AUTH_ERROR_RE = /401|403|auth|login|sign in|token|credential|expired|unauthorized/i

export function localizeUnavailableReason(reason: string, t: Translate = translate): string {
  const normalized = reason.trim()
  if (/unsupported api/i.test(normalized)) {
    return t('modelRoute.failureUnsupportedApi', '当前提供商配置的接口协议暂不支持')
  }
  if (/usable api key|key variable/i.test(normalized)) {
    return t('modelRoute.failureMissingApiKey', '缺少可用的 API 密钥，请检查配置')
  }
  if (/https api address|local\/private http endpoint/i.test(normalized)) {
    return t('modelRoute.failureInvalidApiAddress', '接口地址无效，请填写 HTTPS 或局域网 HTTP 地址')
  }
  if (/configuration is missing|invalid cc switch configuration|invalid model/i.test(normalized)) {
    return t('modelRoute.failureInvalidConfig', '提供商配置无效或损坏，请检查配置')
  }
  return normalized
}

export function describeProviderSourceFailure(
  reading: ProviderRateLimits | null | undefined,
  unavailableReason: string | undefined,
  t: Translate = translate
): ProviderSourceFailureSummary | null {
  if (unavailableReason) {
    return { reason: localizeUnavailableReason(unavailableReason, t), action: 'reauth' }
  }
  if (!reading || !isRateLimitRefreshFailedWithoutQuota(reading)) {
    return null
  }
  const kind = reading.usageMetadata?.failureKind
  const mapped = kind ? FAILURE_BY_KIND[kind] : undefined
  if (mapped) {
    return { reason: t(mapped.key, mapped.fallback), action: mapped.action }
  }
  const raw = reading.error?.trim()
  if (raw) {
    if (AUTH_ERROR_RE.test(raw)) {
      return {
        reason: t('modelRoute.failureNeedsAuth', '登录凭证已失效，需重新认证'),
        action: 'reauth'
      }
    }
    return { reason: raw.length > 48 ? `${raw.slice(0, 47)}…` : raw, action: 'retry' }
  }
  return { reason: t('modelRoute.failureGeneric', '额度刷新失败，点击重试'), action: 'retry' }
}
