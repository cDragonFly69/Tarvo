import { useState } from 'react'
import { Check, ChevronDown, KeyRound, Plus, RotateCw, Settings2, Users } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandSeparator
} from '@/components/ui/command'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { useTranslate } from '@/i18n/use-translate'
import { useAppStore } from '@/store/index'
import type { ImageApiProfile } from '../../../../shared/dravion-tools/image-api-contract'
import type { ImageStudioAccount } from '../../../../shared/dravion-tools/image-studio-contract'
import { ImageApiSettings } from './ImageApiSettings'
import { ImageStudioModelPicker } from './ImageStudioModelPicker'
import { useImageStudioDraft } from './image-studio-draft'

export function ImageStudioSourcePicker(props: {
  accounts: ImageStudioAccount[] | null
  accountsLoading: boolean
  accountsError: string | null
  refreshAccounts: () => Promise<void>
  profiles: ImageApiProfile[]
  profilesLoading: boolean
  profilesError: string | null
  refreshProfiles: () => Promise<void>
  sourceReady: boolean
}) {
  const t = useTranslate()
  const { source } = useImageStudioDraft()
  const [open, setOpen] = useState(false)
  const [apiEditor, setApiEditor] = useState<{ profile?: ImageApiProfile } | null>(null)
  const selectedAccounts = source?.kind === 'accounts' ? source.accountIds : []
  const selectedProfile =
    source?.kind === 'api'
      ? props.profiles.find((entry) => entry.id === source.profile.id)
      : undefined
  const selectedAccount =
    selectedAccounts.length === 1
      ? props.accounts?.find((entry) => entry.id === selectedAccounts[0])
      : undefined
  const sourceLabel =
    selectedProfile?.name ??
    selectedAccount?.name ??
    (selectedAccounts.length > 1
      ? t('dravionTools.image.selectedAccounts', '{{count}} accounts selected', {
          count: selectedAccounts.length
        })
      : source
        ? t('dravionTools.image.sourceUnavailable', 'Selected source unavailable')
        : t('dravionTools.image.chooseSource', 'Choose an account or API'))
  const refresh = () => {
    void props.refreshAccounts()
    void props.refreshProfiles()
  }
  const pickAccount = (id: string) => {
    const current = selectedAccounts.filter((entry) =>
      props.accounts?.some((account) => account.id === entry && account.ready)
    )
    const ids = current.includes(id) ? current.filter((entry) => entry !== id) : [...current, id]
    useImageStudioDraft.setState({
      source: ids.length ? { kind: 'accounts', accountIds: ids } : null
    })
  }
  const openAccounts = () => {
    setOpen(false)
    const store = useAppStore.getState()
    store.openSettingsPage()
    store.openSettingsTarget({ pane: 'accounts', repoId: null, hostScope: { kind: 'local' } })
  }
  return (
    <div className="flex shrink-0 flex-wrap items-center gap-3 border-b border-border/60 px-4 py-3">
      <Popover
        open={open}
        onOpenChange={(value) => {
          setOpen(value)
          if (value) {
            refresh()
          }
        }}
      >
        <PopoverTrigger asChild>
          <Button
            type="button"
            variant="outline"
            role="combobox"
            aria-expanded={open}
            aria-label={t('dravionTools.image.api.generationSource', 'Generation source')}
            className="min-h-10 max-w-full"
          >
            {source?.kind === 'api' ? (
              <KeyRound className="size-5" />
            ) : (
              <Users className="size-5" />
            )}
            <span className="max-w-72 truncate">{sourceLabel}</span>
            <ChevronDown className="size-4 shrink-0" />
          </Button>
        </PopoverTrigger>
        <PopoverContent align="start" className="w-[min(26rem,calc(100vw-2rem))]">
          <Command>
            <CommandInput
              placeholder={t('dravionTools.image.searchSources', 'Search accounts and APIs…')}
            />
            <CommandList className="max-h-[min(28rem,60vh)]">
              <CommandEmpty>
                {t('dravionTools.image.noSources', 'No matching sources.')}
              </CommandEmpty>
              <CommandGroup heading={t('dravionTools.image.sourceAccounts', 'Accounts')}>
                {props.accountsError ? (
                  <p role="alert" className="px-2 py-2 text-sm text-destructive">
                    {props.accountsError}
                  </p>
                ) : null}
                {props.accountsLoading ? (
                  <p role="status" className="px-2 py-2 text-xs text-muted-foreground">
                    {t('dravionTools.image.checkingPlans', 'Checking accounts and plans…')}
                  </p>
                ) : null}
                {!props.accountsLoading && !props.accounts?.length ? (
                  <p className="px-2 py-2 text-sm text-muted-foreground">
                    {t(
                      'dravionTools.image.addAccount',
                      'Sign in to Codex, or add an account in Tavro.'
                    )}
                  </p>
                ) : null}
                {props.accounts?.map((account) => (
                  <CommandItem
                    key={account.id}
                    value={`account:${account.id}`}
                    keywords={[account.name, account.plan ?? '']}
                    selection="palette"
                    className="min-h-11"
                    disabled={props.accountsLoading || !account.ready}
                    aria-current={selectedAccounts.includes(account.id) || undefined}
                    onSelect={() => pickAccount(account.id)}
                  >
                    <Users className="size-5 shrink-0" />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate">{account.name}</span>
                      <span className="block text-xs text-muted-foreground">
                        {account.reason ??
                          [
                            account.plan,
                            account.source === 'system'
                              ? t('dravionTools.image.systemAccount', 'Current client sign-in')
                              : t('dravionTools.image.managedAccount', 'Added account')
                          ]
                            .filter(Boolean)
                            .join(' · ')}
                      </span>
                    </span>
                    <span className="size-4 shrink-0">
                      {selectedAccounts.includes(account.id) ? <Check className="size-4" /> : null}
                    </span>
                  </CommandItem>
                ))}
              </CommandGroup>
              <CommandSeparator />
              <CommandGroup heading="API">
                {props.profilesError ? (
                  <p role="alert" className="px-2 py-2 text-sm text-destructive">
                    {props.profilesError}
                  </p>
                ) : null}
                {!props.profilesLoading && props.profiles.length === 0 ? (
                  <p className="px-2 py-2 text-sm text-muted-foreground">
                    {t('dravionTools.image.api.choose', 'Add or select an image API.')}
                  </p>
                ) : null}
                {props.profiles.map((profile) => (
                  <CommandItem
                    key={profile.id}
                    value={`api:${profile.id}`}
                    keywords={[profile.name, profile.model]}
                    selection="palette"
                    className="min-h-11"
                    disabled={props.profilesLoading}
                    aria-current={
                      (source?.kind === 'api' && source.profile.id === profile.id) || undefined
                    }
                    onSelect={() => {
                      useImageStudioDraft.setState({
                        source: {
                          kind: 'api',
                          profile: { id: profile.id, revision: profile.revision }
                        }
                      })
                      setOpen(false)
                    }}
                  >
                    <KeyRound className="size-5 shrink-0" />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate">{profile.name}</span>
                      <span className="block truncate text-xs text-muted-foreground">
                        {profile.model}
                      </span>
                    </span>
                    <span className="size-4 shrink-0">
                      {source?.kind === 'api' && source.profile.id === profile.id ? (
                        <Check className="size-4" />
                      ) : null}
                    </span>
                  </CommandItem>
                ))}
              </CommandGroup>
              <CommandSeparator />
              <CommandGroup heading={t('dravionTools.image.addSource', 'Add or manage')}>
                <CommandItem
                  value="add-account"
                  forceMount
                  selection="palette"
                  className="min-h-11"
                  onSelect={openAccounts}
                >
                  <Plus className="size-5" />
                  {t('dravionTools.image.addAccountAction', 'Add account…')}
                </CommandItem>
                <CommandItem
                  value="add-api"
                  forceMount
                  selection="palette"
                  className="min-h-11"
                  onSelect={() => {
                    setOpen(false)
                    setApiEditor({})
                  }}
                >
                  <Plus className="size-5" />
                  {t('dravionTools.image.api.add', 'Add API')}
                </CommandItem>
                {selectedProfile ? (
                  <CommandItem
                    value="edit-api"
                    forceMount
                    selection="palette"
                    className="min-h-11"
                    onSelect={() => {
                      setOpen(false)
                      setApiEditor({ profile: selectedProfile })
                    }}
                  >
                    <Settings2 className="size-5" />
                    {t('dravionTools.image.api.edit', 'Edit API')}
                  </CommandItem>
                ) : null}
              </CommandGroup>
            </CommandList>
          </Command>
          <div className="flex justify-end border-t border-border px-2 py-1.5">
            <Button
              variant="ghost"
              className="min-h-9"
              disabled={props.accountsLoading || props.profilesLoading}
              onClick={refresh}
            >
              <RotateCw className="size-4" />
              {t('dravionTools.image.recheck', 'Check again')}
            </Button>
          </div>
        </PopoverContent>
      </Popover>
      <ImageStudioModelPicker profiles={props.profiles} defaultModel={selectedProfile?.model} />
      {source &&
      !(source.kind === 'api' ? props.profilesLoading : props.accountsLoading) &&
      !props.sourceReady ? (
        <p role="status" className="w-full text-sm text-muted-foreground">
          {source.kind === 'api'
            ? t(
                'dravionTools.image.api.changed',
                'The saved API changed. Select it again to review the current configuration.'
              )
            : t('dravionTools.image.sourceUnavailable', 'Selected source unavailable')}
        </p>
      ) : null}
      {apiEditor ? (
        <ImageApiSettings
          open
          onOpenChange={(value) => {
            if (!value) {
              setApiEditor(null)
            }
          }}
          profile={apiEditor.profile}
          saved={(profile) => {
            useImageStudioDraft.setState({
              source: { kind: 'api', profile: { id: profile.id, revision: profile.revision } }
            })
            void props.refreshProfiles()
          }}
          removed={() => {
            useImageStudioDraft.setState({ source: null })
            void props.refreshProfiles()
          }}
        />
      ) : null}
    </div>
  )
}
