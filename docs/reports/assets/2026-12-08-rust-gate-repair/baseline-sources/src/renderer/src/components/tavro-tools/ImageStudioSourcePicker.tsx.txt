import { useState } from 'react'
import {
  Check,
  ChevronDown,
  KeyRound,
  Plus,
  RotateCw,
  Settings2,
  Sparkles,
  Users
} from 'lucide-react'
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
import type {
  ImageApiProfile,
  ImageApiProviderOption
} from '../../../../shared/tavro-tools/image-api-contract'
import type { ImageStudioAccount } from '../../../../shared/tavro-tools/image-studio-contract'
import { ImageApiSettings } from './ImageApiSettings'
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
  ccProviders: ImageApiProviderOption[]
  refreshCcProviders: () => Promise<void>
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
  const selectedCcProvider = source?.kind === 'cc-switch' ? source.provider : undefined
  const selectedAccount =
    selectedAccounts.length === 1
      ? props.accounts?.find((entry) => entry.id === selectedAccounts[0])
      : undefined

  const codexAccounts = props.accounts?.filter((a) => a.provider !== 'antigravity') ?? []
  const agyAccounts = props.accounts?.filter((a) => a.provider === 'antigravity') ?? []

  const sourceLabel =
    selectedProfile?.name ??
    selectedCcProvider?.name ??
    selectedAccount?.name ??
    (selectedAccounts.length > 1
      ? `已选 ${selectedAccounts.length} 个账号`
      : source
        ? t('tavroTools.image.sourceUnavailable', 'Selected source unavailable')
        : '选择账号或 API')

  const refresh = () => {
    void props.refreshAccounts()
    void props.refreshProfiles()
    void props.refreshCcProviders()
  }

  const pickAccount = (id: string) => {
    const current = selectedAccounts.filter((entry) =>
      props.accounts?.some((account) => account.id === entry && account.ready)
    )
    const ids = current.includes(id) ? current.filter((entry) => entry !== id) : [...current, id]
    useImageStudioDraft.setState({
      source: ids.length ? { kind: 'accounts', accountIds: ids } : null,
      model: null
    })
  }

  const openAccounts = () => {
    setOpen(false)
    const store = useAppStore.getState()
    store.openSettingsPage()
    store.openSettingsTarget({ pane: 'accounts', repoId: null, hostScope: { kind: 'local' } })
  }

  return (
    <>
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
            variant="ghost"
            size="sm"
            role="combobox"
            aria-expanded={open}
            aria-label="选择生图来源"
            className="h-8 gap-1.5 rounded-lg border border-border/70 bg-secondary/40 px-2.5 text-xs font-medium text-foreground hover:bg-accent"
          >
            {source?.kind === 'api' || source?.kind === 'cc-switch' ? (
              <KeyRound className="size-3.5 shrink-0 text-muted-foreground" />
            ) : selectedAccount?.provider === 'antigravity' ? (
              <Sparkles className="size-3.5 shrink-0 text-primary" />
            ) : (
              <Users className="size-3.5 shrink-0 text-muted-foreground" />
            )}
            <span className="max-w-44 truncate">{sourceLabel}</span>
            <ChevronDown className="size-3.5 shrink-0 text-muted-foreground" />
          </Button>
        </PopoverTrigger>
        <PopoverContent
          align="start"
          side="top"
          sideOffset={8}
          className="w-[min(25rem,calc(100vw-2rem))] p-0"
        >
          <Command>
            <CommandInput placeholder="搜索账号、已配置渠道或自定义 API…" />
            <CommandList className="max-h-[min(26rem,55vh)]">
              <CommandEmpty>没有匹配的生图来源。</CommandEmpty>

              <CommandGroup heading="Codex 账号（支持多选轮换）">
                {props.accountsError ? (
                  <p role="alert" className="px-2 py-1.5 text-xs text-destructive">
                    {props.accountsError}
                  </p>
                ) : null}
                {props.accountsLoading ? (
                  <p role="status" className="px-2 py-1.5 text-xs text-muted-foreground">
                    正在检测账号状态…
                  </p>
                ) : null}
                {!props.accountsLoading && codexAccounts.length === 0 ? (
                  <p className="px-2 py-1.5 text-xs text-muted-foreground">
                    暂无可用本机 Codex 账号。
                  </p>
                ) : null}
                {codexAccounts.map((account) => (
                  <CommandItem
                    key={account.id}
                    value={`codex:${account.id}`}
                    keywords={[account.name, account.plan ?? '', 'codex']}
                    disabled={props.accountsLoading || !account.ready}
                    onSelect={() => pickAccount(account.id)}
                    className="py-2"
                  >
                    <Users className="size-4 shrink-0 text-muted-foreground" />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-xs font-medium">{account.name}</span>
                      <span className="block truncate text-[11px] text-muted-foreground">
                        {account.reason ??
                          [account.plan, account.source === 'system' ? '客户端登录' : 'Tavro 托管']
                            .filter(Boolean)
                            .join(' · ')}
                      </span>
                    </span>
                    {selectedAccounts.includes(account.id) ? (
                      <Check className="size-4 shrink-0 text-primary" />
                    ) : null}
                  </CommandItem>
                ))}
              </CommandGroup>

              {agyAccounts.length > 0 ? (
                <>
                  <CommandSeparator />
                  <CommandGroup heading="Antigravity 账号（支持多选轮换）">
                    {agyAccounts.map((account) => (
                      <CommandItem
                        key={account.id}
                        value={`agy:${account.id}`}
                        keywords={[account.name, 'antigravity', 'gemini', 'google']}
                        disabled={props.accountsLoading || !account.ready}
                        onSelect={() => pickAccount(account.id)}
                        className="py-2"
                      >
                        <Sparkles className="size-4 shrink-0 text-primary" />
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-xs font-medium">{account.name}</span>
                          <span className="block truncate text-[11px] text-muted-foreground">
                            Antigravity · Gemini / Imagen
                          </span>
                        </span>
                        {selectedAccounts.includes(account.id) ? (
                          <Check className="size-4 shrink-0 text-primary" />
                        ) : null}
                      </CommandItem>
                    ))}
                  </CommandGroup>
                </>
              ) : null}

              {props.ccProviders.length > 0 ? (
                <>
                  <CommandSeparator />
                  <CommandGroup heading="已配置 API 渠道（直连免配）">
                    {props.ccProviders.map((provider) => {
                      const isSelected =
                        source?.kind === 'cc-switch' &&
                        source.provider.credential.providerId === provider.credential.providerId &&
                        source.provider.credential.app === provider.credential.app
                      return (
                        <CommandItem
                          key={`${provider.credential.app}:${provider.credential.providerId}`}
                          value={`ccs:${provider.credential.app}:${provider.credential.providerId}`}
                          keywords={[
                            provider.name,
                            provider.baseUrl ?? '',
                            ...(provider.models ?? [])
                          ]}
                          onSelect={() => {
                            useImageStudioDraft.setState({
                              source: {
                                kind: 'cc-switch',
                                provider,
                                format: provider.defaultFormat
                              },
                              model: provider.credential.model,
                              rotation: false
                            })
                            setOpen(false)
                          }}
                          className="py-2"
                        >
                          <KeyRound className="size-4 shrink-0 text-muted-foreground" />
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-xs font-medium">
                              {provider.name}
                            </span>
                            <span className="block truncate text-[11px] text-muted-foreground">
                              {provider.baseUrl ?? provider.credential.model}
                            </span>
                          </span>
                          {isSelected ? <Check className="size-4 shrink-0 text-primary" /> : null}
                        </CommandItem>
                      )
                    })}
                  </CommandGroup>
                </>
              ) : null}

              <CommandSeparator />
              <CommandGroup heading="自定义生图 API">
                {props.profilesError ? (
                  <p role="alert" className="px-2 py-1.5 text-xs text-destructive">
                    {props.profilesError}
                  </p>
                ) : null}
                {props.profiles.map((profile) => {
                  const isSelected = source?.kind === 'api' && source.profile.id === profile.id
                  return (
                    <CommandItem
                      key={profile.id}
                      value={`api:${profile.id}`}
                      keywords={[profile.name, profile.model, profile.baseUrl]}
                      onSelect={() => {
                        useImageStudioDraft.setState({
                          source: {
                            kind: 'api',
                            profile: { id: profile.id, revision: profile.revision }
                          },
                          model: profile.model,
                          rotation: false
                        })
                        setOpen(false)
                      }}
                      className="py-2"
                    >
                      <KeyRound className="size-4 shrink-0 text-muted-foreground" />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-xs font-medium">{profile.name}</span>
                        <span className="block truncate text-[11px] text-muted-foreground">
                          {profile.model} · {profile.format}
                        </span>
                      </span>
                      <button
                        type="button"
                        aria-label={`编辑 ${profile.name}`}
                        onClick={(event) => {
                          event.stopPropagation()
                          setOpen(false)
                          setApiEditor({ profile })
                        }}
                        className="rounded p-1 text-muted-foreground hover:bg-accent hover:text-foreground"
                      >
                        <Settings2 className="size-3.5" />
                      </button>
                      {isSelected ? <Check className="size-4 shrink-0 text-primary" /> : null}
                    </CommandItem>
                  )
                })}
                <CommandItem
                  value="action:add-api"
                  onSelect={() => {
                    setOpen(false)
                    setApiEditor({})
                  }}
                >
                  <Plus className="size-4" />
                  <span className="text-xs">添加自定义生图 API…</span>
                </CommandItem>
                <CommandItem value="action:refresh" onSelect={refresh}>
                  <RotateCw className="size-4" />
                  <span className="text-xs">刷新账号与渠道列表</span>
                </CommandItem>
                <CommandItem value="action:manage-accounts" onSelect={openAccounts}>
                  <Settings2 className="size-4" />
                  <span className="text-xs">管理 Tavro 账号…</span>
                </CommandItem>
              </CommandGroup>
            </CommandList>
          </Command>
        </PopoverContent>
      </Popover>

      <ImageApiSettings
        open={apiEditor !== null}
        onOpenChange={(next) => {
          if (!next) {
            setApiEditor(null)
          }
        }}
        profile={apiEditor?.profile}
        saved={(saved) => {
          useImageStudioDraft.setState({
            source: { kind: 'api', profile: { id: saved.id, revision: saved.revision } },
            model: saved.model,
            rotation: false
          })
          void props.refreshProfiles()
        }}
        removed={() => {
          if (source?.kind === 'api' && source.profile.id === apiEditor?.profile?.id) {
            useImageStudioDraft.setState({ source: null, model: null })
          }
          void props.refreshProfiles()
        }}
      />
    </>
  )
}
