import { useState } from 'react'
import { FolderOpen } from 'lucide-react'
import { LOCAL_EXECUTION_HOST_ID } from '../../../../../../shared/execution-host/execution-host'
import type {
  ProjectHostSetup,
  ProjectHostSetupUpdateArgs,
  ProjectHostSetupUpdateResult
} from '../../../../../../shared/project/project-types'
import { useTranslate } from '@/i18n/use-translate'
import { Button } from '../../../ui/button'
import { Input } from '../../../ui/input'
import { Label } from '../../../ui/label'

type RepositoryHostSetupEditFormProps = {
  setup: ProjectHostSetup
  defaultDisplayName: string
  onSave: (args: ProjectHostSetupUpdateArgs) => Promise<ProjectHostSetupUpdateResult | null>
  onClose: () => void
}

export function RepositoryHostSetupEditForm({
  setup,
  defaultDisplayName,
  onSave,
  onClose
}: RepositoryHostSetupEditFormProps): React.JSX.Element {
  const t = useTranslate()
  const initialDisplayName = setup.displayName || defaultDisplayName
  const initialPath = setup.path || ''
  const [displayName, setDisplayName] = useState(initialDisplayName)
  const [pathValue, setPathValue] = useState(initialPath)
  const [isSaving, setIsSaving] = useState(false)
  const [isPickingFolder, setIsPickingFolder] = useState(false)

  const isLocalHost = setup.hostId === LOCAL_EXECUTION_HOST_ID
  const canBrowseLocalFolder =
    isLocalHost &&
    typeof window !== 'undefined' &&
    typeof window.api?.repos?.pickFolder === 'function'
  const requiresPath = setup.repoId.trim().length > 0

  const trimmedDisplayName = displayName.trim()
  const trimmedPath = pathValue.trim()
  const displayNameChanged = trimmedDisplayName !== initialDisplayName.trim()
  const pathChanged = trimmedPath !== initialPath.trim()
  const hasChanges = displayNameChanged || pathChanged
  const isInvalid = !trimmedDisplayName || (requiresPath && !trimmedPath)

  const handleBrowse = async (): Promise<void> => {
    if (!canBrowseLocalFolder || isSaving || isPickingFolder) {
      return
    }
    setIsPickingFolder(true)
    return (async () => {
      const picked = await window.api.repos.pickFolder()
      if (picked) {
        setPathValue(picked)
      }
    })().finally(() => {
      setIsPickingFolder(false)
    })
  }

  const handleSubmit = async (): Promise<void> => {
    if (isSaving || isInvalid || !hasChanges) {
      return
    }
    const updates: ProjectHostSetupUpdateArgs['updates'] = {}
    if (displayNameChanged) {
      updates.displayName = trimmedDisplayName
    }
    if (pathChanged) {
      updates.path = trimmedPath
    }
    setIsSaving(true)
    return (async () => {
      const result = await onSave({
        setupId: setup.id,
        hostId: setup.hostId,
        updates
      })
      if (result) {
        onClose()
      }
    })().finally(() => {
      setIsSaving(false)
    })
  }

  const handleKeyDown = (event: React.KeyboardEvent<HTMLInputElement>): void => {
    if (event.key === 'Escape') {
      event.preventDefault()
      if (!isSaving) {
        onClose()
      }
    } else if (event.key === 'Enter') {
      event.preventDefault()
      void handleSubmit()
    }
  }

  return (
    <div className="mt-2.5 space-y-3 rounded-md border border-border bg-background p-3">
      <div className="space-y-1.5">
        <Label
          htmlFor={`host-setup-name-${setup.id}`}
          className="text-xs font-medium text-muted-foreground"
        >
          {t('auto.components.settings.RepositoryPane.hostSetupProjectName', 'Project name')}
        </Label>
        <Input
          id={`host-setup-name-${setup.id}`}
          value={displayName}
          disabled={isSaving}
          aria-invalid={!trimmedDisplayName}
          onChange={(event) => setDisplayName(event.target.value)}
          onKeyDown={handleKeyDown}
          placeholder={t(
            'auto.components.settings.RepositoryPane.hostSetupProjectNamePlaceholder',
            'Project name'
          )}
          className="h-8 text-sm"
        />
      </div>
      <div className="space-y-1.5">
        <Label
          htmlFor={`host-setup-path-${setup.id}`}
          className="text-xs font-medium text-muted-foreground"
        >
          {isLocalHost
            ? t('auto.components.settings.RepositoryPane.hostSetupLocalPath', 'Local path')
            : t('auto.components.settings.RepositoryPane.hostSetupPath', 'Project path')}
        </Label>
        <div className="flex items-center gap-2">
          <Input
            id={`host-setup-path-${setup.id}`}
            value={pathValue}
            disabled={isSaving}
            aria-invalid={requiresPath && !trimmedPath}
            onChange={(event) => setPathValue(event.target.value)}
            onKeyDown={handleKeyDown}
            placeholder={t(
              'auto.components.settings.RepositoryPane.setupExistingFolderPathPlaceholder',
              '/path/to/project/on/host'
            )}
            className="h-8 min-w-0 flex-1 font-mono text-xs"
          />
          {canBrowseLocalFolder ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={isSaving || isPickingFolder}
              onClick={() => void handleBrowse()}
            >
              <FolderOpen className="size-4" />
              {t('auto.components.settings.RepositoryPane.browseLocalPath', 'Browse')}
            </Button>
          ) : null}
        </div>
      </div>
      <div className="flex justify-end gap-2">
        <Button type="button" variant="ghost" size="sm" disabled={isSaving} onClick={onClose}>
          {t('auto.components.settings.RepositoryPane.cancelEditSetup', 'Cancel')}
        </Button>
        <Button
          type="button"
          size="sm"
          disabled={isSaving || isInvalid || !hasChanges}
          onClick={() => void handleSubmit()}
        >
          {isSaving
            ? t('auto.components.settings.RepositoryPane.savingSetup', 'Saving...')
            : t('auto.components.settings.RepositoryPane.saveSetup', 'Save')}
        </Button>
      </div>
    </div>
  )
}
