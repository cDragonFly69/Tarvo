import type React from 'react'
import { useState } from 'react'
import { Plus, X } from 'lucide-react'
import {
  formatProxyBypassList,
  parseProxyBypassList
} from '../../../../../../shared/network/network-proxy'
import { useTranslate } from '@/i18n/use-translate'
import { Button } from '../../../ui/button'
import { Input } from '../../../ui/input'
import { Label } from '../../../ui/label'

type AgentNetworkBypassRulesEditorProps = {
  bypassValue: string | undefined
  onCommit: (nextValue: string) => void
}

export function AgentNetworkBypassRulesEditor({
  bypassValue,
  onCommit
}: AgentNetworkBypassRulesEditorProps): React.JSX.Element {
  const t = useTranslate()
  const [bypassDraft, setBypassDraft] = useState('')
  const bypassRules = parseProxyBypassList(bypassValue)

  const handleAddBypassRule = (): void => {
    const incoming = parseProxyBypassList(bypassDraft)
    if (incoming.length === 0) {
      return
    }
    setBypassDraft('')
    onCommit(formatProxyBypassList([...bypassRules, ...incoming]))
  }

  const handleRemoveBypassRule = (rule: string): void => {
    onCommit(formatProxyBypassList(bypassRules.filter((item) => item !== rule)))
  }

  return (
    <div className="space-y-2">
      <Label htmlFor="agent-network-bypass-input">
        {t('settings.agentProxy.bypassLabel', 'Direct hosts (bypass proxy)')}
      </Label>
      <p className="text-xs text-muted-foreground">
        {t(
          'settings.agentProxy.bypassHint',
          'These hosts connect directly without going through the proxy (NO_PROXY).'
        )}
      </p>
      {bypassRules.length > 0 ? (
        <div className="flex flex-wrap gap-1.5">
          {bypassRules.map((rule) => (
            <span
              key={rule}
              className="inline-flex items-center gap-1 rounded-md border border-border/70 bg-muted/40 px-2 py-0.5 font-mono text-xs text-foreground"
            >
              {rule}
              <Button
                type="button"
                variant="ghost-muted"
                size="icon-xs"
                aria-label={t('settings.agentProxy.removeBypass', 'Remove {{host}}', {
                  host: rule
                })}
                onClick={() => handleRemoveBypassRule(rule)}
                className="size-4"
              >
                <X className="size-3" />
              </Button>
            </span>
          ))}
        </div>
      ) : null}
      <div className="flex items-center gap-2">
        <Input
          id="agent-network-bypass-input"
          value={bypassDraft}
          onChange={(event) => setBypassDraft(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault()
              handleAddBypassRule()
            }
          }}
          placeholder={t(
            'settings.agentProxy.bypassPlaceholder',
            'localhost, 127.0.0.1, *.corp.local'
          )}
          autoCapitalize="none"
          autoCorrect="off"
          autoComplete="off"
          spellCheck={false}
          variant="code"
        />
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={!bypassDraft.trim()}
          onClick={handleAddBypassRule}
          className="shrink-0"
        >
          <Plus className="size-3.5" />
          {t('settings.agentProxy.addBypass', 'Add')}
        </Button>
      </div>
    </div>
  )
}
