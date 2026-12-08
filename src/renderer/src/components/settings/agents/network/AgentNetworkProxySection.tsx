import type React from 'react'
import { useCallback, useEffect, useState } from 'react'
import { Check, Loader2, RefreshCw } from 'lucide-react'
import type { GlobalSettings } from '../../../../../../shared/settings/global-settings-types'
import {
  parseManualProxyInput,
  type ProxyProbeResult,
  type ProxyUrlFailureCode
} from '../../../../../../shared/network/network-proxy'
import { cn } from '@/lib/class-names'
import { useTranslate } from '@/i18n/use-translate'
import { Button } from '../../../ui/button'
import { Input } from '../../../ui/input'
import { Label } from '../../../ui/label'
import { SearchableSetting } from '../../section-layout/SearchableSetting'
import { SettingsGroup } from '../../section-layout/SettingsGroup'
import { AgentNetworkBypassRulesEditor } from './AgentNetworkBypassRulesEditor'
import {
  describeProbeRoute,
  proxyErrorText,
  readRememberedManualProxyUrl,
  rememberManualProxyUrl,
  runProxyProbeRequest
} from './agent-network-proxy-presentation'

type ProxyMode = 'auto' | 'manual'

type AgentNetworkProxySectionProps = {
  settings: GlobalSettings
  updateSettings: (updates: Partial<GlobalSettings>) => void | Promise<void>
}

type ProxyDraftState = {
  sourceUrl: string
  mode: ProxyMode
  urlDraft: string
  urlError: ProxyUrlFailureCode | null
  savedFeedback: boolean
}

function createDraftState(activeProxyUrl: string): ProxyDraftState {
  if (activeProxyUrl) {
    rememberManualProxyUrl(activeProxyUrl)
  }
  return {
    sourceUrl: activeProxyUrl,
    mode: activeProxyUrl ? 'manual' : 'auto',
    urlDraft: activeProxyUrl || readRememberedManualProxyUrl(),
    urlError: null,
    savedFeedback: false
  }
}

export function AgentNetworkProxySection({
  settings,
  updateSettings
}: AgentNetworkProxySectionProps): React.JSX.Element {
  const t = useTranslate()
  const probeApi = window.api.settings.managedNetwork?.probeProxy
  const activeProxyUrl = settings.httpProxyUrl?.trim() ?? ''

  const [draftState, setDraftState] = useState<ProxyDraftState>(() =>
    createDraftState(activeProxyUrl)
  )
  if (draftState.sourceUrl !== activeProxyUrl) {
    setDraftState(createDraftState(activeProxyUrl))
  }

  const [probe, setProbe] = useState<ProxyProbeResult | null>(null)
  const [probing, setProbing] = useState(false)
  const [testOutcome, setTestOutcome] = useState<ProxyProbeResult | null>(null)
  const [testing, setTesting] = useState(false)

  const runRouteProbe = useCallback(async (): Promise<void> => {
    if (!probeApi) {
      return
    }
    setProbing(true)
    const result = await runProxyProbeRequest(probeApi)
    setProbe(result)
    setProbing(false)
  }, [probeApi])

  useEffect(() => {
    void runRouteProbe()
  }, [runRouteProbe, activeProxyUrl])

  const handleSelectMode = (nextMode: ProxyMode): void => {
    setTestOutcome(null)
    if (nextMode === 'auto') {
      if (activeProxyUrl) {
        rememberManualProxyUrl(activeProxyUrl)
        setDraftState((current) => ({
          ...current,
          mode: 'auto',
          urlError: null,
          savedFeedback: false
        }))
        void Promise.resolve(updateSettings({ httpProxyUrl: '' })).then(() => runRouteProbe())
        return
      }
      setDraftState((current) => ({
        ...current,
        mode: 'auto',
        urlError: null,
        savedFeedback: false
      }))
      return
    }
    setDraftState((current) => ({
      ...current,
      mode: 'manual',
      urlDraft: current.urlDraft.trim() || readRememberedManualProxyUrl(),
      urlError: null,
      savedFeedback: false
    }))
  }

  const handleApplyManualProxy = async (): Promise<void> => {
    const parsed = parseManualProxyInput(draftState.urlDraft)
    if (!parsed.ok) {
      setDraftState((current) => ({ ...current, urlError: parsed.code }))
      return
    }
    if (!parsed.value) {
      setDraftState((current) => ({ ...current, urlError: 'invalid' }))
      return
    }
    setTestOutcome(null)
    rememberManualProxyUrl(parsed.value)
    setDraftState((current) => ({
      ...current,
      urlDraft: parsed.value,
      urlError: null,
      savedFeedback: true
    }))
    await Promise.resolve(updateSettings({ httpProxyUrl: parsed.value }))
    await runRouteProbe()
  }

  const handleTestDraftProxy = async (): Promise<void> => {
    if (!probeApi) {
      return
    }
    const parsed = parseManualProxyInput(draftState.urlDraft)
    if (!parsed.ok) {
      setDraftState((current) => ({ ...current, urlError: parsed.code }))
      setTestOutcome(null)
      return
    }
    if (!parsed.value) {
      setDraftState((current) => ({ ...current, urlError: 'invalid' }))
      setTestOutcome(null)
      return
    }
    setDraftState((current) => ({ ...current, urlError: null }))
    setTesting(true)
    const result = await runProxyProbeRequest(probeApi, { candidateUrl: parsed.value })
    setTestOutcome(result)
    setTesting(false)
  }

  const statusTone = probing
    ? 'bg-muted-foreground'
    : probe?.reachable === false
      ? 'bg-destructive'
      : probe && probe.source !== 'none'
        ? 'bg-primary'
        : 'bg-muted-foreground/50'

  const candidateToFill =
    probe?.detectedCandidate && probe.detectedCandidate.endpoint !== draftState.urlDraft.trim()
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
          'bypass'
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
                    : activeProxyUrl
                      ? t('settings.agentProxy.routeManual', 'Using manual proxy: {{address}}', {
                          address: activeProxyUrl
                        })
                      : t(
                          'settings.agentProxy.routeDirect',
                          'Direct connection (no proxy detected)'
                        )}
              </p>
              {!probing && probe?.reachable && probe.latencyMs !== null ? (
                <p className="text-xs text-muted-foreground">
                  {t('settings.agentProxy.reachableLatency', 'Proxy reachable · {{ms}} ms', {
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
              onClick={() => handleSelectMode('auto')}
            >
              {t('settings.agentProxy.modeAuto', 'Automatic')}
            </Button>
            <Button
              type="button"
              variant={draftState.mode === 'manual' ? 'secondary' : 'ghost'}
              size="xs"
              onClick={() => handleSelectMode('manual')}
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
                  onClick={() =>
                    setDraftState((current) => ({
                      ...current,
                      urlDraft: candidateToFill.endpoint,
                      urlError: null,
                      savedFeedback: false
                    }))
                  }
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
                onChange={(event) => {
                  setDraftState((current) => ({
                    ...current,
                    urlDraft: event.target.value,
                    urlError: null,
                    savedFeedback: false
                  }))
                  setTestOutcome(null)
                }}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') {
                    event.preventDefault()
                    void handleApplyManualProxy()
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
                  disabled={testing || !draftState.urlDraft.trim()}
                  onClick={() => void handleTestDraftProxy()}
                  className="shrink-0"
                >
                  {testing ? <Loader2 className="size-3.5 animate-spin" /> : null}
                  {t('settings.agentProxy.testButton', 'Test')}
                </Button>
              ) : null}
              <Button
                type="button"
                size="sm"
                disabled={!draftState.urlDraft.trim()}
                onClick={() => void handleApplyManualProxy()}
                className="shrink-0"
              >
                {draftState.savedFeedback ? <Check className="size-3.5" /> : null}
                {t('settings.agentProxy.applyButton', 'Use proxy')}
              </Button>
            </div>
            {draftState.urlError ? (
              <p className="text-xs text-destructive">{proxyErrorText(draftState.urlError, t)}</p>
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
                      'Connected to {{address}} ({{ms}} ms).',
                      {
                        address: testOutcome.endpoint ?? draftState.urlDraft.trim(),
                        ms: testOutcome.latencyMs ?? 1
                      }
                    )
                  : t(
                      'settings.agentProxy.testUnreachable',
                      '{{address}} did not respond{{reason}}.',
                      {
                        address: testOutcome.endpoint ?? draftState.urlDraft.trim(),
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

        <AgentNetworkBypassRulesEditor
          bypassValue={settings.httpProxyBypassRules}
          onCommit={(httpProxyBypassRules) => void updateSettings({ httpProxyBypassRules })}
        />
      </SearchableSetting>
    </SettingsGroup>
  )
}
