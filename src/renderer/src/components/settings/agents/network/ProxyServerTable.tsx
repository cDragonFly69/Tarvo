import type React from 'react'
import { ChevronRight, Lock } from 'lucide-react'
import {
  STRUCTURED_PROXY_OVERRIDE_SCHEMES,
  STRUCTURED_PROXY_PROTOCOLS,
  normalizeStructuredProxyProtocol,
  type StructuredProxyOverrideScheme
} from '../../../../../../shared/network/network-proxy'
import { cn } from '@/lib/class-names'
import { useTranslate } from '@/i18n/use-translate'
import { Button } from '../../../ui/button'
import { Checkbox } from '../../../ui/checkbox'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '../../../ui/collapsible'
import { Input } from '../../../ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../../../ui/select'
import type {
  StructuredProxyDraft,
  StructuredProxyOverrideDraft,
  StructuredProxyServerDraft
} from './structured-proxy-draft'

const TABLE_GRID =
  'grid grid-cols-[minmax(72px,0.75fr)_minmax(96px,0.95fr)_minmax(140px,1.55fr)_minmax(80px,0.7fr)_36px] items-center gap-2'

type ProxyServerTableProps = {
  draft: StructuredProxyDraft
  disabled: boolean
  authOpen: boolean
  advancedOpen: boolean
  onAuthOpenChange: (open: boolean) => void
  onAdvancedOpenChange: (open: boolean) => void
  onDefaultServerChange: (patch: Partial<StructuredProxyServerDraft>) => void
  onOverrideChange: (
    scheme: StructuredProxyOverrideScheme,
    patch: Partial<StructuredProxyOverrideDraft>
  ) => void
  onProxyDnsViaSocksChange: (checked: boolean) => void
}

function ProtocolOptions({ includeInherit }: { includeInherit?: boolean }): React.JSX.Element {
  const t = useTranslate()
  return (
    <>
      {includeInherit ? (
        <SelectItem value="inherit">
          {t('settings.agentProxy.form.inheritDefault', 'Inherit')}
        </SelectItem>
      ) : null}
      {STRUCTURED_PROXY_PROTOCOLS.map((protocol) => (
        <SelectItem key={protocol} value={protocol}>
          {protocol.toUpperCase()}
        </SelectItem>
      ))}
    </>
  )
}

export function ProxyServerTable({
  draft,
  disabled,
  authOpen,
  advancedOpen,
  onAuthOpenChange,
  onAdvancedOpenChange,
  onDefaultServerChange,
  onOverrideChange,
  onProxyDnsViaSocksChange
}: ProxyServerTableProps): React.JSX.Element {
  const t = useTranslate()
  const hasCredentials = Boolean(draft.defaultServer.username || draft.defaultServer.password)

  return (
    <div
      data-proxy-server-table=""
      className="overflow-hidden rounded-md border border-border/50 bg-background/30"
    >
      <div
        className={cn(
          TABLE_GRID,
          'border-b border-border/50 bg-muted/25 px-2.5 py-2 text-2xs font-medium text-muted-foreground'
        )}
      >
        <span>{t('settings.agentProxy.form.columns.urlProtocol', 'URL protocol')}</span>
        <span>{t('settings.agentProxy.form.columns.proxyProtocol', 'Proxy protocol')}</span>
        <span>{t('settings.agentProxy.form.columns.proxyServer', 'Proxy server')}</span>
        <span>{t('settings.agentProxy.form.columns.proxyPort', 'Proxy port')}</span>
        <span
          className="flex justify-center"
          title={t('settings.agentProxy.form.columns.auth', 'Authentication')}
        >
          <Lock className="size-3.5" aria-hidden="true" />
          <span className="sr-only">
            {t('settings.agentProxy.form.columns.auth', 'Authentication')}
          </span>
        </span>
      </div>

      <div
        data-proxy-server-row="default"
        className={cn(TABLE_GRID, 'border-b border-border/40 px-2.5 py-2.5')}
      >
        <span className="text-sm text-foreground">
          {t('settings.agentProxy.form.defaultRow', '(Default)')}
        </span>
        <Select
          value={draft.defaultServer.protocol}
          disabled={disabled}
          onValueChange={(value) => {
            const protocol = normalizeStructuredProxyProtocol(value)
            if (protocol) {
              onDefaultServerChange({ protocol })
            }
          }}
        >
          <SelectTrigger
            data-proxy-protocol="default"
            aria-label={t('settings.agentProxy.form.defaultProtocolAria', 'Default proxy protocol')}
            size="sm"
            className="h-9 w-full text-xs"
          >
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <ProtocolOptions />
          </SelectContent>
        </Select>
        <Input
          data-proxy-host="default"
          aria-label={t('settings.agentProxy.form.defaultServerAria', 'Default proxy server')}
          value={draft.defaultServer.host}
          disabled={disabled}
          onChange={(event) => onDefaultServerChange({ host: event.target.value })}
          placeholder={t('settings.agentProxy.form.hostPlaceholder', '127.0.0.1')}
          autoCapitalize="none"
          autoCorrect="off"
          autoComplete="off"
          spellCheck={false}
          className="h-9"
        />
        <Input
          data-proxy-port="default"
          aria-label={t('settings.agentProxy.form.defaultPortAria', 'Default proxy port')}
          value={draft.defaultServer.port}
          disabled={disabled}
          onChange={(event) => onDefaultServerChange({ port: event.target.value })}
          placeholder={t('settings.agentProxy.form.portPlaceholder', '7897')}
          inputMode="numeric"
          autoComplete="off"
          className="h-9 font-mono text-xs md:text-xs"
        />
        <Button
          type="button"
          data-proxy-auth-toggle=""
          data-auth-configured={hasCredentials ? 'true' : 'false'}
          variant="ghost"
          size="icon"
          disabled={disabled}
          aria-expanded={authOpen}
          aria-pressed={hasCredentials}
          aria-label={
            hasCredentials
              ? t('settings.agentProxy.form.auth.configuredAria', 'Proxy authentication configured')
              : t('settings.agentProxy.form.auth.configureAria', 'Configure proxy authentication')
          }
          onClick={() => onAuthOpenChange(!authOpen)}
          className={cn(
            'size-9 shrink-0 rounded-md',
            hasCredentials
              ? 'bg-primary/10 text-primary hover:bg-primary/15 hover:text-primary'
              : 'text-muted-foreground'
          )}
        >
          <Lock
            className={cn('size-4', hasCredentials && 'stroke-[2.25]')}
            fill={hasCredentials ? 'currentColor' : 'none'}
            aria-hidden="true"
          />
        </Button>
      </div>

      {authOpen ? (
        <div data-proxy-auth-panel="" className="border-b border-border/40 bg-muted/15 px-2.5 py-3">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <label className="min-w-0 space-y-1.5">
              <span className="block text-xs font-medium text-muted-foreground">
                {t('settings.agentProxy.form.auth.username', 'Username')}
              </span>
              <Input
                data-proxy-auth-username=""
                aria-label={t('settings.agentProxy.form.auth.usernameAria', 'Proxy username')}
                value={draft.defaultServer.username}
                disabled={disabled}
                onChange={(event) => onDefaultServerChange({ username: event.target.value })}
                placeholder={t('settings.agentProxy.form.auth.usernamePlaceholder', 'Optional')}
                autoCapitalize="none"
                autoCorrect="off"
                autoComplete="off"
                spellCheck={false}
                className="h-9"
              />
            </label>
            <label className="min-w-0 space-y-1.5">
              <span className="block text-xs font-medium text-muted-foreground">
                {t('settings.agentProxy.form.auth.password', 'Password')}
              </span>
              <Input
                data-proxy-auth-password=""
                aria-label={t('settings.agentProxy.form.auth.passwordAria', 'Proxy password')}
                type="password"
                value={draft.defaultServer.password}
                disabled={disabled}
                onChange={(event) => onDefaultServerChange({ password: event.target.value })}
                placeholder={t('settings.agentProxy.form.auth.passwordPlaceholder', 'Optional')}
                autoCapitalize="none"
                autoCorrect="off"
                autoComplete="off"
                spellCheck={false}
                className="h-9"
              />
            </label>
          </div>
          <p className="mt-2 text-xs text-muted-foreground">
            {t(
              'settings.agentProxy.form.auth.hint',
              'Optional. Credentials stay masked in this form and are redacted from logs and errors.'
            )}
          </p>
        </div>
      ) : null}

      <Collapsible open={advancedOpen} onOpenChange={onAdvancedOpenChange}>
        <CollapsibleTrigger asChild>
          <button
            type="button"
            data-proxy-advanced-toggle=""
            disabled={disabled}
            className="flex w-full items-center gap-1.5 border-b border-border/40 px-2.5 py-2 text-left text-xs font-medium text-muted-foreground transition-colors outline-none hover:bg-accent/40 hover:text-foreground focus-visible:bg-accent/40 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50"
          >
            <ChevronRight
              className={cn(
                'size-3.5 shrink-0 transition-transform motion-reduce:transition-none',
                advancedOpen && 'rotate-90'
              )}
              aria-hidden="true"
            />
            {t('settings.agentProxy.form.advanced.toggle', 'Show advanced settings')}
          </button>
        </CollapsibleTrigger>
        <CollapsibleContent>
          <div data-proxy-advanced-panel="" className="border-b border-border/40 bg-muted/10">
            <p className="px-2.5 pt-2.5 pb-1 text-xs text-muted-foreground">
              {t(
                'settings.agentProxy.form.advanced.overrideHint',
                'Leave a row empty to inherit the default proxy.'
              )}
            </p>
            {STRUCTURED_PROXY_OVERRIDE_SCHEMES.map((scheme) => {
              const override = draft.overrides[scheme]
              const schemeLabel = `${scheme}://`
              return (
                <div
                  key={scheme}
                  data-proxy-server-row={scheme}
                  className={cn(TABLE_GRID, 'px-2.5 py-1.5')}
                >
                  <span className="font-mono text-xs text-muted-foreground">{schemeLabel}</span>
                  <Select
                    value={override.protocol || 'inherit'}
                    disabled={disabled}
                    onValueChange={(value) => {
                      const protocol = normalizeStructuredProxyProtocol(value)
                      onOverrideChange(scheme, {
                        protocol: value === 'inherit' ? '' : (protocol ?? '')
                      })
                    }}
                  >
                    <SelectTrigger
                      data-proxy-protocol={scheme}
                      aria-label={t(
                        'settings.agentProxy.form.overrideProtocolAria',
                        '{{scheme}} proxy protocol',
                        { scheme: schemeLabel }
                      )}
                      size="sm"
                      className="h-9 w-full text-xs"
                    >
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <ProtocolOptions includeInherit />
                    </SelectContent>
                  </Select>
                  <Input
                    data-proxy-host={scheme}
                    aria-label={t(
                      'settings.agentProxy.form.overrideServerAria',
                      '{{scheme}} proxy server',
                      { scheme: schemeLabel }
                    )}
                    value={override.host}
                    disabled={disabled}
                    onChange={(event) => onOverrideChange(scheme, { host: event.target.value })}
                    placeholder={t(
                      'settings.agentProxy.form.inheritHostPlaceholder',
                      'Inherit default'
                    )}
                    autoCapitalize="none"
                    autoCorrect="off"
                    autoComplete="off"
                    spellCheck={false}
                    className="h-9"
                  />
                  <Input
                    data-proxy-port={scheme}
                    aria-label={t(
                      'settings.agentProxy.form.overridePortAria',
                      '{{scheme}} proxy port',
                      { scheme: schemeLabel }
                    )}
                    value={override.port}
                    disabled={disabled}
                    onChange={(event) => onOverrideChange(scheme, { port: event.target.value })}
                    placeholder={t('settings.agentProxy.form.inheritPortPlaceholder', 'Inherit')}
                    inputMode="numeric"
                    autoComplete="off"
                    className="h-9 font-mono text-xs md:text-xs"
                  />
                  <span aria-hidden="true" />
                </div>
              )
            })}
            <div className="px-2.5 py-2.5">
              <div className="flex items-start gap-2">
                <Checkbox
                  id="agent-network-proxy-remote-dns"
                  data-proxy-remote-dns=""
                  checked={draft.proxyDnsViaSocks}
                  disabled={disabled}
                  onCheckedChange={(checked) => onProxyDnsViaSocksChange(checked === true)}
                  className="mt-0.5"
                />
                <label
                  htmlFor="agent-network-proxy-remote-dns"
                  className="min-w-0 cursor-pointer text-sm text-foreground"
                >
                  {t(
                    'settings.agentProxy.form.advanced.remoteDns',
                    'Proxy DNS requests via SOCKS proxy'
                  )}
                  <span className="mt-0.5 block text-xs text-muted-foreground">
                    {t(
                      'settings.agentProxy.form.advanced.remoteDnsHint',
                      'SOCKS5 proxies use socks5h:// so hostnames resolve remotely.'
                    )}
                  </span>
                </label>
              </div>
            </div>
          </div>
        </CollapsibleContent>
      </Collapsible>
    </div>
  )
}
