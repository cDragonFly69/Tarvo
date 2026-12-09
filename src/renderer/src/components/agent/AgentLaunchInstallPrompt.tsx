import { ExternalLink } from 'lucide-react'
import { ManagedRuntimeInstallRow } from '@/components/managed-runtime/ManagedRuntimeInstallRow'
import { Button } from '@/components/ui/button'
import { useTranslate } from '@/i18n/use-translate'
import { getAgentCatalog } from '@/lib/agent-catalog/agent-catalog'
import { openAppHttpLinkFromAnchor } from '@/lib/browser/navigation/app-http-link-open'
import { useManagedRuntimeInstall } from '@/runtime/hosts/installation/use-managed-runtime-install'
import { parseExecutionHostId } from '../../../../shared/execution-host/execution-host'
import type { AgentPickerEntry } from '../../../../shared/agent-launch/picker/agent-launch-picker'
import type { RuntimeClientTarget } from '../../../../shared/remote-runtime/host-catalog/runtime-client-target'

/** An agent the host lacks: installs in-app via Tavro's managed runtime when available, else links to its homepage. */
export function AgentLaunchInstallPrompt({ entry }: { entry: AgentPickerEntry }) {
  const t = useTranslate()
  const homepageUrl = getAgentCatalog().find((agent) => agent.id === entry.agent)?.homepageUrl
  const parsedHost = parseExecutionHostId(entry.rows[0]?.executionHostId)
  const local = (parsedHost?.kind ?? 'local') === 'local'
  const target: RuntimeClientTarget =
    parsedHost?.kind === 'runtime'
      ? { kind: 'environment', environmentId: parsedHost.environmentId }
      : { kind: 'local' }
  const observation = useManagedRuntimeInstall(target, entry.agent, true)
  return (
    <div className="grid gap-2 px-2.5 py-3 text-xs text-muted-foreground">
      <span>
        {local
          ? t('agentPicker.agentNotInstalled', "{{agent}} isn't installed on this machine.", {
              agent: entry.label
            })
          : t('agentPicker.agentNotInstalledOnHost', "{{agent}} isn't installed on this host.", {
              agent: entry.label
            })}
      </span>
      {observation.kind === 'active' ? (
        <ManagedRuntimeInstallRow
          observation={observation}
          agentLabel={entry.label}
          buttonSize="xs"
          menu={false}
        >
          {(line, actions) => (
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="min-w-0 flex-1">{line}</div>
              {actions}
            </div>
          )}
        </ManagedRuntimeInstallRow>
      ) : observation.kind === 'inactive' && homepageUrl ? (
        <div>
          <Button asChild variant="outline" size="xs">
            <a
              href={homepageUrl}
              target="_blank"
              rel="noopener noreferrer"
              onClick={openAppHttpLinkFromAnchor}
            >
              {t('agentPicker.installAgent', 'Install {{agent}}', { agent: entry.label })}
              <ExternalLink className="size-3" />
            </a>
          </Button>
        </div>
      ) : null}
    </div>
  )
}
