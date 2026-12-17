import {
  DEFAULT_PROXY_BYPASS_TEXT,
  STRUCTURED_PROXY_OVERRIDE_SCHEMES,
  buildStructuredProxyServerUrl,
  migrateLegacyProxyConfig,
  normalizeProxyBypassRules,
  normalizeStructuredProxyOverride,
  normalizeStructuredProxyServer,
  parseProxyBypassList,
  resolveStructuredProxyConfig,
  serializeStructuredProxyConfig,
  type NetworkProxySettings,
  type ProxyProbeResult,
  type StructuredProxyConfig,
  type StructuredProxyFailureCode,
  type StructuredProxyOverrideScheme,
  type StructuredProxyProtocol
} from '../../../../../../shared/network/network-proxy'

const PROXY_BYPASS_RULES_MAX_LENGTH = 4096
const STRUCTURED_PROXY_CONFIG_MAX_LENGTH = 8192

export type StructuredProxyServerDraft = {
  protocol: StructuredProxyProtocol
  host: string
  port: string
  username: string
  password: string
}

export type StructuredProxyOverrideDraft = {
  protocol: StructuredProxyProtocol | ''
  host: string
  port: string
}

export type StructuredProxyDraft = {
  defaultServer: StructuredProxyServerDraft
  overrides: Record<StructuredProxyOverrideScheme, StructuredProxyOverrideDraft>
  proxyDnsViaSocks: boolean
  bypassText: string
}

export type StructuredProxyDraftSave = {
  config: StructuredProxyConfig | null
  serializedConfig: string
  defaultUrl: string
  bypassRules: string
  bypassText: string
}

export type StructuredProxyDraftValidation =
  | { ok: true; value: StructuredProxyDraftSave }
  | { ok: false; code: StructuredProxyFailureCode }

function createEmptyOverrides(): Record<
  StructuredProxyOverrideScheme,
  StructuredProxyOverrideDraft
> {
  return {
    http: { protocol: '', host: '', port: '' },
    https: { protocol: '', host: '', port: '' },
    ftp: { protocol: '', host: '', port: '' }
  }
}

export function structuredProxySettingsKey(settings: NetworkProxySettings): string {
  return [
    settings.httpProxyConfig ?? '',
    settings.httpProxyUrl ?? '',
    settings.httpProxyBypassRules ?? ''
  ].join('\u0000')
}

export function createStructuredProxyDraft(settings: NetworkProxySettings): StructuredProxyDraft {
  const config = resolveStructuredProxyConfig(settings)
  const defaultServer: StructuredProxyServerDraft = config
    ? {
        protocol: config.defaultServer.protocol,
        host: config.defaultServer.host,
        port: String(config.defaultServer.port),
        username: config.defaultServer.username,
        password: config.defaultServer.password
      }
    : { protocol: 'http', host: '', port: '', username: '', password: '' }
  const overrides = createEmptyOverrides()
  if (config) {
    for (const scheme of STRUCTURED_PROXY_OVERRIDE_SCHEMES) {
      const override = config.overrides?.[scheme]
      if (override) {
        overrides[scheme] = {
          protocol: override.protocol,
          host: override.host,
          port: String(override.port)
        }
      }
    }
  }
  const savedBypass = parseProxyBypassList(settings.httpProxyBypassRules)
  const hasSavedStructuredConfig = Boolean(settings.httpProxyConfig?.trim())
  const bypassText =
    savedBypass.length > 0
      ? savedBypass.join('\n')
      : hasSavedStructuredConfig
        ? ''
        : DEFAULT_PROXY_BYPASS_TEXT
  return {
    defaultServer,
    overrides,
    proxyDnsViaSocks: config?.proxyDnsViaSocks ?? false,
    bypassText
  }
}

export function validateStructuredProxyDraft(
  draft: StructuredProxyDraft
): StructuredProxyDraftValidation {
  if (draft.bypassText.length > PROXY_BYPASS_RULES_MAX_LENGTH) {
    return { ok: false, code: 'tooLong' }
  }
  const bypassRules = normalizeProxyBypassRules(draft.bypassText)
  const bypassText = bypassRules ? bypassRules.split(';').join('\n') : ''

  const overrides: StructuredProxyConfig['overrides'] = {}
  let hasOverrides = false
  for (const scheme of STRUCTURED_PROXY_OVERRIDE_SCHEMES) {
    const overrideDraft = draft.overrides[scheme]
    const host = overrideDraft.host.trim()
    const port = overrideDraft.port.trim()
    if (!host && !port) {
      continue
    }
    if (!host || !port) {
      return { ok: false, code: 'invalidOverride' }
    }
    const override = normalizeStructuredProxyOverride({
      protocol: overrideDraft.protocol || draft.defaultServer.protocol,
      host,
      port
    })
    if (!override.ok) {
      return { ok: false, code: override.code }
    }
    overrides[scheme] = override.value
    hasOverrides = true
  }

  const host = draft.defaultServer.host.trim()
  const port = draft.defaultServer.port.trim()
  if (!host && !port) {
    const hasCredentials = Boolean(draft.defaultServer.username || draft.defaultServer.password)
    if (hasOverrides || hasCredentials) {
      return { ok: false, code: 'missingHost' }
    }
    return {
      ok: true,
      value: {
        config: null,
        serializedConfig: '',
        defaultUrl: '',
        bypassRules,
        bypassText
      }
    }
  }
  if (!host) {
    return { ok: false, code: 'missingHost' }
  }
  if (!port) {
    return { ok: false, code: 'invalidPort' }
  }
  const defaultServer = normalizeStructuredProxyServer({
    protocol: draft.defaultServer.protocol,
    host,
    port,
    username: draft.defaultServer.username,
    password: draft.defaultServer.password
  })
  if (!defaultServer.ok) {
    return { ok: false, code: defaultServer.code }
  }
  const config: StructuredProxyConfig = {
    version: 1,
    defaultServer: defaultServer.value,
    overrides,
    proxyDnsViaSocks: draft.proxyDnsViaSocks
  }
  const serializedConfig = serializeStructuredProxyConfig(config)
  if (serializedConfig.length > STRUCTURED_PROXY_CONFIG_MAX_LENGTH) {
    return { ok: false, code: 'tooLong' }
  }
  return {
    ok: true,
    value: {
      config,
      serializedConfig,
      defaultUrl: buildStructuredProxyServerUrl(defaultServer.value, config.proxyDnsViaSocks),
      bypassRules,
      bypassText
    }
  }
}

export function applyDetectedCandidateToDraft(
  draft: StructuredProxyDraft,
  endpoint: string
): StructuredProxyDraft {
  const config = migrateLegacyProxyConfig(endpoint)
  if (!config) {
    return draft
  }
  return {
    ...draft,
    defaultServer: {
      protocol: config.defaultServer.protocol,
      host: config.defaultServer.host,
      port: String(config.defaultServer.port),
      username: config.defaultServer.username,
      password: config.defaultServer.password
    }
  }
}

export type ProxyDraftState = {
  sourceKey: string
  draft: StructuredProxyDraft
  error: StructuredProxyFailureCode | null
  savedFeedback: boolean
  test?: { pending: boolean; result?: ProxyProbeResult | null }
}

export function createProxyDraftState(settings: NetworkProxySettings): ProxyDraftState {
  return {
    sourceKey: structuredProxySettingsKey(settings),
    draft: createStructuredProxyDraft(settings),
    error: null,
    savedFeedback: false
  }
}
