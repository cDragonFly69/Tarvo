import type {
  ProjectHostSetup,
  ProjectHostSetupUpdateArgs,
  ProjectHostSetupUpdateResult
} from '../../../../../../shared/project/project-types'
import { useTranslate } from '@/i18n/use-translate'
import { cn } from '../../../../lib/class-names'
import { Button } from '../../../ui/button'
import { SettingsBadge } from '../../form-controls/SettingsFormControls'
import { RepositoryHostSetupEditForm } from './RepositoryHostSetupEditForm'

type RepositoryHostSetupRowProps = {
  setup: ProjectHostSetup
  defaultDisplayName: string
  setupHostLabel: string
  setupStateLabel: string
  setupReady: boolean
  isCurrentSetup: boolean
  isEditingSetup: boolean
  canEditSetup: boolean
  canOpenSetup: boolean
  canRemoveSetup: boolean
  runtimeOwnerWorkspaceWindowClosed: boolean
  runtimeOwnerHostLabel: string
  onEdit: () => void
  onCloseEdit: () => void
  onSaveEdit: (args: ProjectHostSetupUpdateArgs) => Promise<ProjectHostSetupUpdateResult | null>
  onOpen: () => void
  onRemove: () => Promise<void>
}

export function RepositoryHostSetupRow({
  setup,
  defaultDisplayName,
  setupHostLabel,
  setupStateLabel,
  setupReady,
  isCurrentSetup,
  isEditingSetup,
  canEditSetup,
  canOpenSetup,
  canRemoveSetup,
  runtimeOwnerWorkspaceWindowClosed,
  runtimeOwnerHostLabel,
  onEdit,
  onCloseEdit,
  onSaveEdit,
  onOpen,
  onRemove
}: RepositoryHostSetupRowProps): React.JSX.Element {
  const t = useTranslate()
  const displayProjectName = setup.displayName?.trim() || defaultDisplayName

  return (
    <div
      data-current={isCurrentSetup ? 'true' : undefined}
      className={cn(
        'w-full px-3 py-2.5 text-left transition-colors',
        isCurrentSetup ? 'bg-accent' : ''
      )}
    >
      <div className="flex w-full items-start gap-3">
        <div className="min-w-0 flex-1">
          <div className="flex min-w-0 items-center gap-2">
            <span className="truncate text-sm font-medium">{setupHostLabel}</span>
            <SettingsBadge tone={setupReady ? 'accent' : 'muted'}>{setupStateLabel}</SettingsBadge>
          </div>
          {displayProjectName ? (
            <p className="mt-0.5 truncate text-xs text-foreground/80">{displayProjectName}</p>
          ) : null}
          <p className="mt-0.5 truncate font-mono text-2xs text-muted-foreground">
            {setup.path ||
              t('auto.components.settings.RepositoryPane.setupPathPending', 'Path pending')}
          </p>
          {runtimeOwnerWorkspaceWindowClosed ? (
            // RPC cannot open a remote desktop window; direct users to the owning host.
            <p className="mt-1 text-2xs text-muted-foreground">
              {t(
                'auto.components.settings.RepositoryPane.hostWorkspaceWindowClosedHelp',
                'The server is reachable but its Tavro window is closed. Open Tavro on {{value0}} to use this setup.',
                { value0: runtimeOwnerHostLabel }
              )}
            </p>
          ) : null}
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {isCurrentSetup ? (
            <SettingsBadge>
              {t('auto.components.settings.RepositoryPane.currentSetup', 'Current')}
            </SettingsBadge>
          ) : null}
          {canEditSetup && !isEditingSetup ? (
            <Button type="button" variant="outline" size="sm" onClick={onEdit}>
              {t('auto.components.settings.RepositoryPane.editSetup', 'Edit')}
            </Button>
          ) : null}
          {!isCurrentSetup && canOpenSetup ? (
            <Button type="button" variant="outline" size="sm" onClick={onOpen}>
              {t('auto.components.settings.RepositoryPane.openSetup', 'Open')}
            </Button>
          ) : null}
          {canRemoveSetup ? (
            <Button type="button" variant="outline" size="sm" onClick={() => void onRemove()}>
              {t('auto.components.settings.RepositoryPane.removeSetup', 'Remove')}
            </Button>
          ) : null}
        </div>
      </div>
      {isEditingSetup ? (
        <RepositoryHostSetupEditForm
          key={`${setup.id}:${setup.displayName}:${setup.path}`}
          setup={setup}
          defaultDisplayName={defaultDisplayName}
          onSave={onSaveEdit}
          onClose={onCloseEdit}
        />
      ) : null}
    </div>
  )
}
