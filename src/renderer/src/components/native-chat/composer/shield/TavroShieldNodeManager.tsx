import { useState } from 'react'
import { Activity, Loader2, Pencil, Plus, Trash2, Wand2 } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { useTranslate } from '@/i18n/use-translate'
import { cn } from '@/lib/class-names'
import type {
  ShieldNode,
  ShieldNodeInput,
  ShieldNodeProtocol,
  ShieldNodeTestResult
} from './shield-panel-types'

type NodeDraft = {
  id?: string
  label: string
  protocol: ShieldNodeProtocol
  host: string
  port: string
  username: string
  password: string
  regionNote: string
  timezone: string
}

const EMPTY_DRAFT: NodeDraft = {
  label: '',
  protocol: 'socks5',
  host: '',
  port: '1080',
  username: '',
  password: '',
  regionNote: '',
  timezone: ''
}

function draftFromNode(node: ShieldNode): NodeDraft {
  return {
    id: node.id,
    label: node.label,
    protocol: node.protocol,
    host: node.host,
    port: String(node.port),
    username: node.username ?? '',
    password: node.password ?? '',
    regionNote: node.regionNote ?? '',
    timezone: node.timezone ?? ''
  }
}

type TavroShieldNodeManagerProps = {
  nodes: readonly ShieldNode[]
  saving: boolean
  autoConfiguring?: boolean
  testingNodeId: string | null
  onAutoConfigureProxy?: () => Promise<void>
  onUpsertNode: (node: ShieldNodeInput) => Promise<void>
  onDeleteNode: (nodeId: string) => Promise<void>
  onTestNode: (nodeId: string) => Promise<ShieldNodeTestResult | null>
}

export function TavroShieldNodeManager({
  nodes,
  saving,
  autoConfiguring = false,
  testingNodeId,
  onAutoConfigureProxy,
  onUpsertNode,
  onDeleteNode,
  onTestNode
}: TavroShieldNodeManagerProps): React.JSX.Element {
  const t = useTranslate()
  const [editing, setEditing] = useState<NodeDraft | null>(null)
  const [formError, setFormError] = useState<string | null>(null)

  const submitDraft = async (event: React.FormEvent): Promise<void> => {
    event.preventDefault()
    if (!editing) {
      return
    }
    const host = editing.host.trim()
    const portNum = Number.parseInt(editing.port.trim(), 10)
    if (!host) {
      setFormError(
        t('components.native-chat.composer.shield.nodeHostRequired', 'Enter a proxy host.')
      )
      return
    }
    if (!Number.isInteger(portNum) || portNum < 1 || portNum > 65535) {
      setFormError(
        t('components.native-chat.composer.shield.nodePortInvalid', 'Port must be 1–65535.')
      )
      return
    }
    setFormError(null)
    await onUpsertNode({
      ...(editing.id ? { id: editing.id } : {}),
      label: editing.label.trim() || `${host}:${portNum}`,
      protocol: editing.protocol,
      host,
      port: portNum,
      ...(editing.username.trim() ? { username: editing.username.trim() } : {}),
      ...(editing.password ? { password: editing.password } : {}),
      ...(editing.regionNote.trim() ? { regionNote: editing.regionNote.trim() } : {}),
      ...(editing.timezone.trim() ? { timezone: editing.timezone.trim() } : {})
    })
    setEditing(null)
  }

  return (
    <div
      data-testid="shield-node-manager"
      className="space-y-2 rounded-lg border border-border/80 bg-muted/30 p-2.5"
    >
      <div className="flex items-center justify-between gap-2">
        <span className="text-2xs font-medium text-foreground">
          {t('components.native-chat.composer.shield.proxyNodesTitle', 'Proxy nodes')}
        </span>
        {!editing && (
          <div className="flex items-center gap-1">
            {onAutoConfigureProxy && (
              <Button
                type="button"
                variant="outline"
                size="xs"
                disabled={saving || autoConfiguring}
                data-testid="shield-node-manager-auto-detect-btn"
                onClick={() => void onAutoConfigureProxy()}
                className="h-6 gap-1 px-1.5 text-2xs"
              >
                {autoConfiguring ? (
                  <Loader2 className="size-3 animate-spin" aria-hidden />
                ) : (
                  <Wand2 className="size-3" aria-hidden />
                )}
                {t(
                  'components.native-chat.composer.shield.autoDetectProxyBtn',
                  'Auto-detect local proxy'
                )}
              </Button>
            )}
            <Button
              type="button"
              variant="ghost"
              size="xs"
              data-testid="shield-node-add-btn"
              onClick={() => {
                setFormError(null)
                setEditing(EMPTY_DRAFT)
              }}
              className="h-6 gap-1 px-1.5 text-2xs"
            >
              <Plus className="size-3" aria-hidden />
              {t('components.native-chat.composer.shield.addNode', 'Add node')}
            </Button>
          </div>
        )}
      </div>

      {nodes.length === 0 && !editing && (
        <p className="text-2xs text-muted-foreground">
          {t(
            'components.native-chat.composer.shield.noNodesYet',
            'No custom nodes configured yet.'
          )}
        </p>
      )}

      {nodes.length > 0 && (
        <ul className="space-y-1.5">
          {nodes.map((node) => {
            const isTesting = testingNodeId === node.id
            return (
              <li
                key={node.id}
                data-testid={`shield-node-row-${node.id}`}
                className="flex items-center justify-between gap-2 rounded-md border border-border/60 bg-background/80 px-2 py-1.5"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5">
                    <Badge variant="outline" size="network" className="uppercase">
                      {node.protocol}
                    </Badge>
                    <span className="truncate text-2xs font-medium text-foreground">
                      {node.label}
                    </span>
                    {node.lastTestOk === true && node.lastLatencyMs != null && (
                      <Badge variant="success" size="network">
                        {node.lastLatencyMs}ms
                      </Badge>
                    )}
                    {node.lastTestOk === false && (
                      <Badge variant="destructive" size="network">
                        {t('components.native-chat.composer.shield.nodeTestFailed', 'Offline')}
                      </Badge>
                    )}
                  </div>
                  <p className="mt-0.5 truncate font-mono text-[10px] text-muted-foreground">
                    {node.host}:{node.port}
                    {node.regionNote ? ` · ${node.regionNote}` : ''}
                    {node.timezone ? ` · ${node.timezone}` : ''}
                  </p>
                </div>

                <div className="flex shrink-0 items-center gap-0.5">
                  <Button
                    type="button"
                    variant="ghost"
                    size="xs"
                    disabled={isTesting || saving}
                    data-testid={`shield-node-test-${node.id}`}
                    onClick={() => void onTestNode(node.id)}
                    className="h-6 gap-1 px-1.5 text-[10px]"
                    title={t('components.native-chat.composer.shield.testNode', 'Test')}
                  >
                    <Activity
                      className={cn('size-3', isTesting && 'animate-pulse text-primary')}
                      aria-hidden
                    />
                    <span>{t('components.native-chat.composer.shield.testNode', 'Test')}</span>
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-xs"
                    disabled={saving}
                    aria-label={t('components.native-chat.composer.shield.editNode', 'Edit node')}
                    data-testid={`shield-node-edit-${node.id}`}
                    onClick={() => {
                      setFormError(null)
                      setEditing(draftFromNode(node))
                    }}
                  >
                    <Pencil className="size-3" aria-hidden />
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-xs"
                    disabled={saving}
                    aria-label={t(
                      'components.native-chat.composer.shield.deleteNode',
                      'Delete node'
                    )}
                    data-testid={`shield-node-delete-${node.id}`}
                    onClick={() => void onDeleteNode(node.id)}
                  >
                    <Trash2
                      className="size-3 text-muted-foreground hover:text-destructive"
                      aria-hidden
                    />
                  </Button>
                </div>
              </li>
            )
          })}
        </ul>
      )}

      {editing && (
        <form
          onSubmit={(event) => void submitDraft(event)}
          data-testid="shield-node-form"
          className="space-y-2 rounded-md border border-border bg-background p-2"
        >
          <div className="grid grid-cols-3 gap-1.5">
            <select
              aria-label={t('components.native-chat.composer.shield.protocol', 'Protocol')}
              value={editing.protocol}
              onChange={(event) =>
                setEditing((prev) =>
                  prev ? { ...prev, protocol: event.target.value as ShieldNodeProtocol } : prev
                )
              }
              className="h-7 rounded-md border border-input bg-background px-2 text-2xs text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <option value="socks5">SOCKS5</option>
              <option value="http">HTTP</option>
              <option value="https">HTTPS</option>
            </select>
            <Input
              value={editing.label}
              onChange={(event) =>
                setEditing((prev) => (prev ? { ...prev, label: event.target.value } : prev))
              }
              placeholder={t(
                'components.native-chat.composer.shield.nodeLabel',
                'Label (optional)'
              )}
              className="col-span-2 h-7 text-2xs"
            />
          </div>

          <div className="grid grid-cols-3 gap-1.5">
            <Input
              value={editing.host}
              onChange={(event) =>
                setEditing((prev) => (prev ? { ...prev, host: event.target.value } : prev))
              }
              placeholder={t(
                'components.native-chat.composer.shield.nodeHost',
                'Host (e.g. 127.0.0.1)'
              )}
              aria-label={t('components.native-chat.composer.shield.nodeHostLabel', 'Host')}
              className="col-span-2 h-7 font-mono text-2xs"
            />
            <Input
              value={editing.port}
              onChange={(event) =>
                setEditing((prev) => (prev ? { ...prev, port: event.target.value } : prev))
              }
              placeholder="1080"
              aria-label={t('components.native-chat.composer.shield.nodePort', 'Port')}
              className="h-7 font-mono text-2xs"
            />
          </div>

          <div className="grid grid-cols-2 gap-1.5">
            <Input
              value={editing.username}
              onChange={(event) =>
                setEditing((prev) => (prev ? { ...prev, username: event.target.value } : prev))
              }
              placeholder={t(
                'components.native-chat.composer.shield.nodeUsername',
                'Username (optional)'
              )}
              className="h-7 text-2xs"
            />
            <Input
              type="password"
              value={editing.password}
              onChange={(event) =>
                setEditing((prev) => (prev ? { ...prev, password: event.target.value } : prev))
              }
              placeholder={t(
                'components.native-chat.composer.shield.nodePassword',
                'Password (optional)'
              )}
              className="h-7 text-2xs"
            />
          </div>

          <div className="grid grid-cols-2 gap-1.5">
            <Input
              value={editing.regionNote}
              onChange={(event) =>
                setEditing((prev) => (prev ? { ...prev, regionNote: event.target.value } : prev))
              }
              placeholder={t(
                'components.native-chat.composer.shield.nodeRegion',
                'Region note (e.g. US-West)'
              )}
              className="h-7 text-2xs"
            />
            <Input
              value={editing.timezone}
              onChange={(event) =>
                setEditing((prev) => (prev ? { ...prev, timezone: event.target.value } : prev))
              }
              placeholder={t(
                'components.native-chat.composer.shield.nodeTimezone',
                'Timezone (e.g. America/Los_Angeles)'
              )}
              className="h-7 text-2xs"
            />
          </div>

          {formError && (
            <p role="alert" className="text-[11px] text-destructive">
              {formError}
            </p>
          )}

          <div className="flex items-center justify-end gap-1.5 pt-0.5">
            <Button
              type="button"
              variant="ghost"
              size="xs"
              onClick={() => {
                setFormError(null)
                setEditing(null)
              }}
              className="h-6 px-2 text-2xs"
            >
              {t('common.cancel', 'Cancel')}
            </Button>
            <Button
              type="submit"
              size="xs"
              disabled={saving}
              data-testid="shield-node-save-btn"
              className="h-6 px-2.5 text-2xs"
            >
              {t('common.save', 'Save')}
            </Button>
          </div>
        </form>
      )}
    </div>
  )
}
