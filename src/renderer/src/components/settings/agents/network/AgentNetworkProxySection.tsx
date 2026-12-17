import type React from 'react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { Check, Loader2, RefreshCw } from 'lucide-react'
import type { GlobalSettings } from '../../../../../../shared/settings/global-settings-types'
import {
  buildStructuredProxyServerUrl,
  normalizeProxyUrl,
  type ProxyProbeResult,
  type StructuredProxyFailureCode
} from '../../../../../../shared/network/network-proxy'
import { useAppStore } from '@/store'
import { cn } from '@/lib/class-names'
import { useTranslate } from '@/i18n/use-translate'
import { Button } from '../../../ui/button'
import { SearchableSetting } from '../../section-layout/SearchableSetting'
import { SettingsGroup } from '../../section-layout/SettingsGroup'
import { AgentNetworkBypassRulesEditor } from './AgentNetworkBypassRulesEditor'
import { ProxyCliInstallSection } from './ProxyCliInstallSection'
import { ProxyServerTable } from './ProxyServerTable'
import {
  applyDetectedCandidateToDraft,
  createStructuredProxyDraft,
  structuredProxySettingsKey,
  validateStructuredProxyDraft,
  type StructuredProxyDraft,
  type StructuredProxyOverrideDraft,
  type StructuredProxyServerDraft
} from './structured-proxy-draft'
import {
  describeProbeRoute,
  rememberManualProxyUrl,
  structuredProxyErrorText,
  uncredentialedProxyUrl
} from './agent-network-proxy-presentation'

type AgentNetworkProxySectionProps = {
  settings: GlobalSettings
}

type ProxyDraftState = {
  sourceKey: string
  draft: StructuredProxyDraft
  error: StructuredProxyFailureCode | null
  savedFeedback: boolean
  test?: { pending: boolean; result?: ProxyProbeResult | null }
}

function createProxyDraftState(settings: GlobalSettings): ProxyDraftState {
  return {
    sourceKey: structuredProxySettingsKey(settings),
    draft: createStructuredProxyDraft(settings),
    error: null,
    savedFeedback: false
  }
}

export function AgentNetworkProxySection({
  settings
}: AgentNetworkProxySectionProps): React.JSX.Element {
  const t = useTranslate()
  const updateSettings = useAppStore((s) => s.updateSettingsOrThrow)
  const probeApi = window.api.settings.managedNetwork?.probeProxy
  const activeProxyUrl = settings.httpProxyUrl?.trim() ?? ''
  const activeProxyConfig = settings.httpProxyConfig?.trim() ?? ''
  const sourceKey = structuredProxySettingsKey(settings)

  const [draftState, setDraftState] = useState<ProxyDraftState>(() =>
    createProxyDraftState(settings)
  )
  if (draftState.sourceKey !== sourceKey) {
    setDraftState(createProxyDraftState(settings))
  }

  const [authOpen, setAuthOpen] = useState(false)
  const [advancedOpen, setAdvancedOpen] = useState(false)
  const [probe, setProbe] = useState<ProxyProbeResult | null>(null)
  const [probing, setProbing] = useState(true)
  const testOutcome = draftState.test?.result
  const testing = draftState.test?.pending === true
  const [saving, setSaving] = useState(false)
  const [saveFailed, setSaveFailed] = useState(false)
  const routeGeneration = useRef(0)

  const runRouteProbe = useCallback(async (): Promise<void> => {
    const generation = ++routeGeneration.current
    setProbing(true)
    const result = probeApi ? await probeApi().catch(() => null) : null
    if (routeGeneration.current === generation) {
      setProbe(result)
      setProbing(false)
    }
  }, [probeApi])

  useEffect(() => {
    if (activeProxyUrl) {
      rememberManualProxyUrl(activeProxyUrl)
    }
    void runRouteProbe()
  }, [runRouteProbe, activeProxyUrl, activeProxyConfig])

  const saveProxy = async (updates: Partial<GlobalSettings>): Promise<boolean> => {
    setSaveFailed(false)
    setSaving(true)
    const saved = await updateSettings(updates).then(
      () => true,
      () => false
    )
    setSaving(false)
    setSaveFailed(!saved)
    return saved
  }

  const updateDraft = (updater: (draft: StructuredProxyDraft) => StructuredProxyDraft): void => {
    setSaveFailed(false)
    setDraftState((current) => ({
      ...current,
      draft: updater(current.draft),
      error: null,
      savedFeedback: false,
      test: undefined
    }))
  }

  const updateDefaultServer = (patch: Partial<StructuredProxyServerDraft>): void => {
    updateDraft((draft) => ({
      ...draft,
      defaultServer: { ...draft.defaultServer, ...patch }
    }))
  }

  const updateOverride = (
    scheme: keyof StructuredProxyDraft['overrides'],
    patch: Partial<StructuredProxyOverrideDraft>
  ): void => {
    updateDraft((draft) => ({
      ...draft,
      overrides: {
        ...draft.overrides,
        [scheme]: { ...draft.overrides[scheme], ...patch }
      }
    }))
  }

  const submitTest = async (): Promise<void> => {
    if (saving || testing || !probeApi) {
      return
    }
    const validated = validateStructuredProxyDraft(draftState.draft)
    if (!validated.ok) {
      setDraftState((current) => ({ ...current, error: validated.code }))
      return
    }
    if (!validated.value.config) {
      return
    }
    const request = { pending: true }
    setDraftState((current) => ({
      ...current,
      error: null,
      savedFeedback: false,
      test: request
    }))
    const probeCandidate = buildStructuredProxyServerUrl(
      validated.value.config.defaultServer,
      validated.value.config.proxyDnsViaSocks,
      false
    )
    const result = await probeApi({ candidateUrl: probeCandidate }).catch(() => null)
    setDraftState((current) =>
      current.test === request ? { ...current, test: { pending: false, result } } : current
    )
  }

  const submitDraft = async (): Promise<void> => {
    if (saving) {
      return
    }
    const validated = validateStructuredProxyDraft(draftState.draft)
    if (!validated.ok) {
      setDraftState((current) => ({ ...current, error: validated.code }))
      return
    }
    let updates: Partial<GlobalSettings>
    if (validated.value.config) {
      const normalized = normalizeProxyUrl(validated.value.defaultUrl)
      const savedUrl =
        normalized.ok && normalized.value ? normalized.value : validated.value.defaultUrl
      updates = {
        httpProxyConfig: validated.value.serializedConfig,
        httpProxyUrl: savedUrl,
        httpProxyBypassRules: validated.value.bypassRules
      }
    } else {
      updates = {
        httpProxyConfig: '',
        httpProxyUrl: '',
        httpProxyBypassRules: validated.value.bypassRules
      }
    }
    if (await saveProxy(updates)) {
      const nextSettings = { ...settings, ...updates }
      setDraftState({ ...createProxyDraftState(nextSettings), savedFeedback: true })
      if (
        activeProxyUrl === (nextSettings.httpProxyUrl?.trim() ?? '') &&
        activeProxyConfig === (nextSettings.httpProxyConfig?.trim() ?? '')
      ) {
        void runRouteProbe()
      }
    }
  }

  const draftValidation = validateStructuredProxyDraft(draftState.draft)
  const draftDefaultUrl = draftValidation.ok ? draftValidation.value.defaultUrl : ''
  const candidateToFill =
    probe?.detectedCandidate &&
    uncredentialedProxyUrl(probe.detectedCandidate.endpoint) &&
    probe.detectedCandidate.endpoint !== draftDefaultUrl
      ? probe.detectedCandidate
      : null

  const statusTone = probing
    ? 'bg-muted-foreground'
    : probe?.reachable === false
      ? 'bg-destructive'
      : probe && probe.source !== 'none'
        ? 'bg-primary'
        : 'bg-muted-foreground/50'

  return (
    <SettingsGroup
      title={t('settings.agentProxy.groupTitle', 'Network proxy')}
      description={t(
        'settings.agentProxy.groupDescription',
        'Configure a corporate or local proxy for AI agents, Tavro requests, and local terminals.'
      )}
    >
      <SearchableSetting
        id="agents-network-proxy"
        title={t('settings.agentProxy.groupTitle', 'Network proxy')}
        description={t(
          'settings.agentProxy.groupDescription',
          'Configure a corporate or local proxy for AI agents, Tavro requests, and local terminals.'
        )}
        keywords={[
          'proxy',
          'http_proxy',
          'https_proxy',
          'no_proxy',
          'socks',
          'socks4',
          'socks5',
          'socks5h',
          'intranet',
          'corporate',
          'bypass',
          'cli',
          'download',
          'install'
        ]}
        className="space-y-4 py-2"
      >
        <div className="flex items-center justify-between gap-3 rounded-md border border-border/50 bg-muted/20 px-3 py-2.5">
          <div className="flex min-w-0 items-center gap-2.5">
            {probing ? (
              <Loader2 className="size-3.5 shrink-0 animate-spin text-muted-foreground" />
            ) : (
              <span className={cn('size-2 shrink-0 rounded-full', statusTone)} />
            )}
            <div className="min-w-0">
              <p className="truncate text-xs font-medium text-foreground">
                {probing
                  ? t('settings.agentProxy.checking', 'Checking proxy route…')
                  : probe
                    ? describeProbeRoute(probe, t)
                    : t('settings.agentProxy.checkFailed', 'Could not check the proxy. Try again.')}
              </p>
              {!probing && probe?.reachable && probe.latencyMs !== null ? (
                <p className="text-xs text-muted-foreground">
                  {t('settings.agentProxy.reachableLatency', 'TCP port reachable · {{ms}} ms', {
                    ms: probe.latencyMs
                  })}
                </p>
              ) : null}
            </div>
          </div>
          {probeApi ? (
            <Button
              type="button"
              variant="ghost"
              size="xs"
              disabled={probing}
              onClick={() => void runRouteProbe()}
              className="shrink-0"
            >
              <RefreshCw className={cn('size-3', probing && 'animate-spin')} />
              {t('settings.agentProxy.recheck', 'Recheck')}
            </Button>
          ) : null}
        </div>

        {candidateToFill ? (
          <div className="flex justify-end">
            <Button
              type="button"
              variant="link"
              size="inlineText"
              disabled={saving}
              onClick={() =>
                updateDraft((draft) =>
                  applyDetectedCandidateToDraft(draft, candidateToFill.endpoint)
                )
              }
            >
              {t('settings.agentProxy.fillDetected', 'Use detected ({{address}})', {
                address: candidateToFill.endpoint
              })}
            </Button>
          </div>
        ) : null}

        <ProxyServerTable
          draft={draftState.draft}
          disabled={saving}
          authOpen={authOpen}
          advancedOpen={advancedOpen}
          onAuthOpenChange={setAuthOpen}
          onAdvancedOpenChange={setAdvancedOpen}
          onDefaultServerChange={updateDefaultServer}
          onOverrideChange={updateOverride}
          onProxyDnsViaSocksChange={(proxyDnsViaSocks) =>
            updateDraft((draft) => ({ ...draft, proxyDnsViaSocks }))
          }
        />

        <AgentNetworkBypassRulesEditor
          value={draftState.draft.bypassText}
          disabled={saving}
          onChange={(bypassText) => updateDraft((draft) => ({ ...draft, bypassText }))}
        />

        <div className="space-y-2">
          {draftState.error ? (
            <p role="alert" data-proxy-form-error="" className="text-xs text-destructive">
              {structuredProxyErrorText(draftState.error, t)}
            </p>
          ) : testOutcome === null ? (
            <p role="alert" className="text-xs text-destructive">
              {t('settings.agentProxy.checkFailed', 'Could not check the proxy. Try again.')}
            </p>
          ) : testOutcome ? (
            <p
              className={cn(
                'text-xs',
                testOutcome.reachable ? 'text-foreground' : 'text-destructive'
              )}
            >
              {testOutcome.reachable
                ? t(
                    'settings.agentProxy.testReachable',
                    'TCP port reachable at {{address}} ({{ms}} ms).',
                    {
                      address: testOutcome.endpoint ?? '',
                      ms: testOutcome.latencyMs ?? 1
                    }
                  )
                : t(
                    'settings.agentProxy.testUnreachable',
                    '{{address}} did not respond{{reason}}.',
                    {
                      address: testOutcome.endpoint ?? '',
                      reason: testOutcome.error ? ` (${testOutcome.error})` : ''
                    }
                  )}
            </p>
          ) : (
            <p className="text-xs text-muted-foreground">
              {t(
                'settings.agentProxy.form.hint',
                'Leave the default row empty to use system proxy settings and inherited environment variables.'
              )}
            </p>
          )}
          <div className="flex flex-wrap items-center gap-2">
            {probeApi ? (
              <Button
                type="button"
                data-proxy-test-button=""
                variant="outline"
                size="sm"
                disabled={saving || testing || !draftValidation.ok || !draftValidation.value.config}
                onClick={() => void submitTest()}
              >
                {testing ? <Loader2 className="size-3.5 animate-spin" /> : null}
                {t('settings.agentProxy.testButton', 'Test')}
              </Button>
            ) : null}
            <Button
              type="button"
              data-proxy-apply-button=""
              size="sm"
              disabled={saving}
              onClick={() => void submitDraft()}
            >
              {draftState.savedFeedback ? <Check className="size-3.5" /> : null}
              {t('settings.agentProxy.applyButton', 'Use proxy')}
            </Button>
          </div>
        </div>

        {saveFailed ? (
          <p role="alert" className="text-xs text-destructive">
            {t(
              'settings.agentProxy.saveFailed',
              'Could not save proxy settings. Check the settings and retry.'
            )}
          </p>
        ) : null}

        <ProxyCliInstallSection settings={settings} />
      </SearchableSetting>
    </SettingsGroup>
  )
}
