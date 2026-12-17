import type React from 'react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { Check, Loader2, RefreshCw } from 'lucide-react'
import type { GlobalSettings } from '../../../../../../shared/settings/global-settings-types'
import {
  parseManualProxyInput,
  type ProxyProbeResult,
  type ProxyUrlFailureCode
} from '../../../../../../shared/network/network-proxy'
import { useAppStore } from '@/store'
import { cn } from '@/lib/class-names'
import { useTranslate } from '@/i18n/use-translate'
import { Button } from '../../../ui/button'
import { Input } from '../../../ui/input'
import { Label } from '../../../ui/label'
import { SearchableSetting } from '../../section-layout/SearchableSetting'
import { SettingsGroup } from '../../section-layout/SettingsGroup'
import { AgentNetworkBypassRulesEditor } from './AgentNetworkBypassRulesEditor'
import { ProxyCliInstallSection } from './ProxyCliInstallSection'
import {
  describeProbeRoute,
  proxyErrorText,
  readRememberedManualProxyUrl,
  rememberManualProxyUrl,
  uncredentialedProxyUrl
} from './agent-network-proxy-presentation'

type ProxyMode = 'auto' | 'manual'

type AgentNetworkProxySectionProps = {
  settings: GlobalSettings
}

type ProxyDraftState = {
  sourceUrl: string
  mode: ProxyMode
  urlDraft: string
  urlError: ProxyUrlFailureCode | null
  savedFeedback: boolean
  test?: { pending: boolean; result?: ProxyProbeResult | null }
}

function createDraftState(activeProxyUrl: string): ProxyDraftState {
  return {
    sourceUrl: activeProxyUrl,
    mode: activeProxyUrl ? 'manual' : 'auto',
    urlDraft: activeProxyUrl || readRememberedManualProxyUrl(),
    urlError: null,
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

  const [draftState, setDraftState] = useState<ProxyDraftState>(() =>
    createDraftState(activeProxyUrl)
  )
  if (draftState.sourceUrl !== activeProxyUrl) {
    setDraftState(createDraftState(activeProxyUrl))
  }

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
  }, [runRouteProbe, activeProxyUrl])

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

  const handleSelectMode = async (mode: ProxyMode): Promise<void> => {
    if (saving || draftState.mode === mode) {
      return
    }
    setSaveFailed(false)
    if (mode === 'auto' && activeProxyUrl && !(await saveProxy({ httpProxyUrl: '' }))) {
      return
    }
    setDraftState((current) => ({
      ...current,
      mode,
      test: undefined,
      urlError: null,
      savedFeedback: false
    }))
  }

  const updateDraft = (urlDraft: string): void => {
    setSaveFailed(false)
    setDraftState((current) => ({
      ...current,
      urlDraft,
      test: undefined,
      urlError: null,
      savedFeedback: false
    }))
  }

  const submitDraft = async (testOnly: boolean): Promise<void> => {
    if (saving) {
      return
    }
    const parsed = parseManualProxyInput(draftState.urlDraft)
    if (!parsed.ok || !parsed.value) {
      setDraftState((current) => ({ ...current, urlError: parsed.ok ? 'invalid' : parsed.code }))
      return
    }
    if (testOnly && probeApi) {
      const request = { pending: true }
      setDraftState((current) => ({ ...current, test: request }))
      const result = await probeApi({ candidateUrl: parsed.value }).catch(() => null)
      setDraftState((current) =>
        current.test === request ? { ...current, test: { pending: false, result } } : current
      )
      return
    }
    if (!testOnly && (await saveProxy({ httpProxyUrl: parsed.value }))) {
      setDraftState({ ...createDraftState(parsed.value), savedFeedback: true })
      if (activeProxyUrl === parsed.value) {
        void runRouteProbe()
      }
    }
  }

  const statusTone = probing
    ? 'bg-muted-foreground'
    : probe?.reachable === false
      ? 'bg-destructive'
      : probe && probe.source !== 'none'
        ? 'bg-primary'
        : 'bg-muted-foreground/50'

  const candidateToFill =
    probe?.detectedCandidate &&
    uncredentialedProxyUrl(probe.detectedCandidate.endpoint) &&
    probe.detectedCandidate.endpoint !== draftState.urlDraft.trim()
      ? probe.detectedCandidate
      : null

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
          'socks5',
          'intranet',
          'corporate',
          'bypass',
          'cli',
          'download',
          'install'
        ]}
        className="space-y-4 py-2"
      >
        <div className="flex items-center justify-between gap-3 rounded-md border border-border/60 bg-muted/25 px-3 py-2.5">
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

        <div className="space-y-2">
          <Label>{t('settings.agentProxy.modeLabel', 'Connection mode')}</Label>
          <div className="inline-flex gap-1 rounded-md border border-border/70 bg-muted/30 p-0.5">
            <Button
              type="button"
              variant={draftState.mode === 'auto' ? 'secondary' : 'ghost'}
              size="xs"
              disabled={saving}
              onClick={() => void handleSelectMode('auto')}
            >
              {t('settings.agentProxy.modeAuto', 'Automatic')}
            </Button>
            <Button
              type="button"
              variant={draftState.mode === 'manual' ? 'secondary' : 'ghost'}
              size="xs"
              disabled={saving}
              onClick={() => void handleSelectMode('manual')}
            >
              {t('settings.agentProxy.modeManual', 'Manual proxy')}
            </Button>
          </div>
          <p className="text-xs text-muted-foreground">
            {draftState.mode === 'auto'
              ? t(
                  'settings.agentProxy.modeAutoHint',
                  'Automatically uses system proxy settings and inherited proxy environment variables.'
                )
              : t(
                  'settings.agentProxy.modeManualHint',
                  'Enter a corporate intranet or local proxy address. Applies to all coding agents and new terminals.'
                )}
          </p>
        </div>

        {draftState.mode === 'manual' ? (
          <div className="space-y-2.5 rounded-md border border-border/60 bg-muted/15 p-3">
            <div className="flex items-center justify-between gap-2">
              <Label htmlFor="agent-network-proxy-url">
                {t('settings.agentProxy.proxyUrlLabel', 'Proxy address')}
              </Label>
              {candidateToFill ? (
                <Button
                  type="button"
                  variant="link"
                  size="inlineText"
                  disabled={saving}
                  onClick={() => updateDraft(candidateToFill.endpoint)}
                >
                  {t('settings.agentProxy.fillDetected', 'Use detected ({{address}})', {
                    address: candidateToFill.endpoint
                  })}
                </Button>
              ) : null}
            </div>
            <div className="flex items-center gap-2">
              <Input
                id="agent-network-proxy-url"
                value={draftState.urlDraft}
                disabled={saving}
                onChange={(event) => updateDraft(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') {
                    event.preventDefault()
                    void submitDraft(false)
                  }
                }}
                placeholder={t(
                  'settings.agentProxy.proxyUrlPlaceholder',
                  'http://proxy.corp.local:8080 or socks5://127.0.0.1:7890'
                )}
                autoCapitalize="none"
                autoCorrect="off"
                autoComplete="off"
                spellCheck={false}
                aria-invalid={draftState.urlError ? true : undefined}
                variant="code"
              />
              {probeApi ? (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={saving || testing || !draftState.urlDraft.trim()}
                  onClick={() => void submitDraft(true)}
                  className="shrink-0"
                >
                  {testing ? <Loader2 className="size-3.5 animate-spin" /> : null}
                  {t('settings.agentProxy.testButton', 'Test')}
                </Button>
              ) : null}
              <Button
                type="button"
                size="sm"
                disabled={saving || !draftState.urlDraft.trim()}
                onClick={() => void submitDraft(false)}
                className="shrink-0"
              >
                {draftState.savedFeedback ? <Check className="size-3.5" /> : null}
                {t('settings.agentProxy.applyButton', 'Use proxy')}
              </Button>
            </div>
            {draftState.urlError ? (
              <p className="text-xs text-destructive">{proxyErrorText(draftState.urlError, t)}</p>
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
                  'settings.agentProxy.proxyUrlHint',
                  'Supports http, https, socks4, socks5, optional user:pass@ credentials, or bare host:port.'
                )}
              </p>
            )}
          </div>
        ) : null}

        {saveFailed ? (
          <p role="alert" className="text-xs text-destructive">
            {t(
              'settings.agentProxy.saveFailed',
              'Could not save proxy settings. Check the settings and retry.'
            )}
          </p>
        ) : null}
        <AgentNetworkBypassRulesEditor
          disabled={saving}
          bypassValue={settings.httpProxyBypassRules}
          onCommit={(httpProxyBypassRules) => saveProxy({ httpProxyBypassRules })}
        />
        <ProxyCliInstallSection settings={settings} />
      </SearchableSetting>
    </SettingsGroup>
  )
}
