import type React from 'react'
import { useTranslate } from '@/i18n/use-translate'
import { Label } from '../../../ui/label'
import { Textarea } from '../../../ui/textarea'

type AgentNetworkBypassRulesEditorProps = {
  value: string
  disabled: boolean
  onChange: (nextValue: string) => void
}

export function AgentNetworkBypassRulesEditor({
  value,
  disabled,
  onChange
}: AgentNetworkBypassRulesEditorProps): React.JSX.Element {
  const t = useTranslate()
  return (
    <div className="space-y-2">
      <div className="space-y-0.5">
        <Label htmlFor="agent-network-bypass-input">
          {t('settings.agentProxy.form.bypass.title', 'Do not proxy these addresses')}
        </Label>
        <p className="text-settings-detail text-muted-foreground">
          {t(
            'settings.agentProxy.form.bypass.subtitle',
            'Hosts connected without the proxy (one host per line; wildcard matching rules are supported):'
          )}
        </p>
      </div>
      <Textarea
        id="agent-network-bypass-input"
        data-proxy-bypass-list=""
        value={value}
        disabled={disabled}
        onChange={(event) => onChange(event.target.value)}
        placeholder={t('settings.agentProxy.form.bypass.placeholder', '127.0.0.1\n::1\nlocalhost')}
        autoCapitalize="none"
        autoCorrect="off"
        autoComplete="off"
        spellCheck={false}
        rows={4}
        variant="code"
        className="min-h-[92px] resize-y text-xs leading-5"
      />
    </div>
  )
}
