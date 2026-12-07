import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { ArrowLeft, Plus, Sparkles } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { useAppStore } from '@/store/index'
import { useMountedRef } from '@/hooks/useMountedRef'
import { createNonSecureContextUuid as createBrowserUuid } from '../../../../shared/identifiers/non-secure-context-uuid'
import {
  MAX_STUDIO_REFERENCE_IMAGES,
  type ImageStudioAccount,
  type ImageStudioJob,
  type StudioReferenceImageInput
} from '../../../../shared/tavro-tools/image-studio-contract'
import type {
  ImageApiProfile,
  ImageApiProviderOption
} from '../../../../shared/tavro-tools/image-api-contract'
import { ImageStudioComposer } from './ImageStudioComposer'
import { ImageStudioHistorySidebar } from './ImageStudioHistorySidebar'
import { isImageJobActive, StudioJob } from './ImageStudioResults'
import { displayToolError } from './tavro-tool-error-message'
import { useImageStudioDraft } from './image-studio-draft'

const DEFAULT_IMAGE_MODELS = [
  'gpt-image-1',
  'dall-e-3',
  'gemini-2.5-flash-image',
  'imagen-3.0-generate-002',
  'flux-1.1-pro'
]

async function readFileAsReference(file: File): Promise<StudioReferenceImageInput> {
  const mime = file.type === 'image/jpeg' || file.type === 'image/webp' ? file.type : 'image/png'
  const buffer = await file.arrayBuffer()
  const bytes = new Uint8Array(buffer)
  let binary = ''
  const chunk = 0x8000
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk))
  }
  return {
    name: file.name || 'reference.png',
    mime,
    dataBase64: btoa(binary)
  }
}

export default function ImageStudioPage() {
  const api = window.api?.tavroTools
  const mounted = useMountedRef()
  const closePage = useAppStore((state) => state.closeTavroToolsPage)

  const [accounts, setAccounts] = useState<ImageStudioAccount[] | null>(null)
  const [accountsLoading, setAccountsLoading] = useState(true)
  const [accountsError, setAccountsError] = useState<string | null>(null)
  const [profiles, setProfiles] = useState<ImageApiProfile[]>([])
  const [profilesLoading, setProfilesLoading] = useState(true)
  const [profilesError, setProfilesError] = useState<string | null>(null)
  const [ccProviders, setCcProviders] = useState<ImageApiProviderOption[]>([])

  const { source, model, prompt, count, rotation, aspectRatio, quality, referenceImages } =
    useImageStudioDraft()
  const selectedAccounts = source?.kind === 'accounts' ? source.accountIds : []
  const apiProfile = source?.kind === 'api' ? source.profile : null
  const selectedProfile = profiles.find((entry) => entry.id === apiProfile?.id)

  const sourceReady =
    source?.kind === 'accounts'
      ? !accountsLoading &&
        !accountsError &&
        selectedAccounts.length > 0 &&
        selectedAccounts.every((id) =>
          accounts?.some((account) => account.id === id && account.ready)
        )
      : source?.kind === 'cc-switch'
        ? true
        : source?.kind === 'api' &&
          !profilesLoading &&
          !profilesError &&
          Boolean(selectedProfile && selectedProfile.revision === apiProfile?.revision)

  const [jobs, setJobs] = useState<ImageStudioJob[] | null>(null)
  const [jobId, setJobId] = useState<string | null>(null)
  const [searchQuery, setSearchQuery] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [stopping, setStopping] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const latestJobs = useRef(0)
  const latestAccounts = useRef(0)

  const filteredJobs = useMemo(() => {
    const list = jobs ?? []
    const q = searchQuery.trim().toLowerCase()
    if (!q) {
      return list
    }
    return list.filter(
      (item) =>
        item.prompt.toLowerCase().includes(q) || (item.model?.toLowerCase().includes(q) ?? false)
    )
  }, [jobs, searchQuery])

  const activeJob = jobs?.find((entry) => entry.id === jobId) ?? jobs?.[0]
  const working = jobs?.some(isImageJobActive) ?? false

  const modelChoices = useMemo(() => {
    if (source?.kind === 'cc-switch' && source.provider.models?.length) {
      return [...new Set([...source.provider.models, ...DEFAULT_IMAGE_MODELS])]
    }
    if (source?.kind === 'api' && selectedProfile?.model) {
      return [...new Set([selectedProfile.model, ...DEFAULT_IMAGE_MODELS])]
    }
    return DEFAULT_IMAGE_MODELS
  }, [selectedProfile?.model, source])

  const refreshAccounts = useCallback(async (): Promise<void> => {
    if (!api) {
      return
    }
    const ticket = ++latestAccounts.current
    setAccountsLoading(true)
    setAccountsError(null)
    try {
      const list = await api.imageAccounts()
      if (!mounted.current || ticket !== latestAccounts.current) {
        return
      }
      setAccounts(list)
      if (!useImageStudioDraft.getState().source) {
        const firstReady = list.find((a) => a.ready)
        if (firstReady) {
          useImageStudioDraft.setState({
            source: { kind: 'accounts', accountIds: [firstReady.id] }
          })
        }
      }
    } catch (cause) {
      if (mounted.current && ticket === latestAccounts.current) {
        setAccountsError(displayToolError(cause))
      }
    } finally {
      if (mounted.current && ticket === latestAccounts.current) {
        setAccountsLoading(false)
      }
    }
  }, [api, mounted])

  const refreshProfiles = useCallback(async (): Promise<void> => {
    if (!api) {
      return
    }
    setProfilesLoading(true)
    setProfilesError(null)
    try {
      const next = await api.imageApiProfiles()
      if (mounted.current) {
        setProfiles(next)
      }
    } catch (cause) {
      if (mounted.current) {
        setProfilesError(displayToolError(cause))
      }
    } finally {
      if (mounted.current) {
        setProfilesLoading(false)
      }
    }
  }, [api, mounted])

  const refreshCcProviders = useCallback(async (): Promise<void> => {
    if (!api) {
      return
    }
    try {
      const result = await api.imageApiProviders()
      if (mounted.current) {
        setCcProviders(result.providers)
      }
    } catch {
      /* best-effort */
    }
  }, [api, mounted])

  const refreshJobs = useCallback(async (): Promise<void> => {
    if (!api) {
      return
    }
    const ticket = ++latestJobs.current
    try {
      const next = await api.imageJobs()
      if (mounted.current && ticket === latestJobs.current) {
        setJobs(next)
        setStopping((id) =>
          id && next.some((entry) => entry.id === id && isImageJobActive(entry)) ? id : null
        )
      }
    } catch (cause) {
      if (mounted.current && ticket === latestJobs.current) {
        setError(displayToolError(cause))
      }
    }
  }, [api, mounted])

  useEffect(() => {
    void refreshAccounts()
    void refreshJobs()
    void refreshProfiles()
    void refreshCcProviders()
  }, [refreshAccounts, refreshCcProviders, refreshJobs, refreshProfiles])

  useEffect(() => {
    if (!working) {
      return
    }
    const refreshVisible = (): void => {
      if (document.visibilityState === 'visible') {
        void refreshJobs()
      }
    }
    const timer = window.setInterval(refreshVisible, 1200)
    document.addEventListener('visibilitychange', refreshVisible)
    return () => {
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', refreshVisible)
    }
  }, [refreshJobs, working])

  const addReferenceFiles = async (files: FileList | File[]) => {
    const list = Array.from(files).filter((f) => f.type.startsWith('image/'))
    if (list.length === 0) {
      return
    }
    const current = useImageStudioDraft.getState().referenceImages
    const room = MAX_STUDIO_REFERENCE_IMAGES - current.length
    if (room <= 0) {
      toast.info(`最多添加 ${MAX_STUDIO_REFERENCE_IMAGES} 张参考图`)
      return
    }
    const added = await Promise.all(list.slice(0, room).map(readFileAsReference))
    useImageStudioDraft.setState({ referenceImages: [...current, ...added] })
  }

  const submit = async (event?: FormEvent): Promise<void> => {
    event?.preventDefault()
    const cleanPrompt = prompt.trim()
    if (!api || !cleanPrompt || !sourceReady || submitting) {
      return
    }
    setSubmitting(true)
    setError(null)
    try {
      const created = await api.imageStart({
        id: createBrowserUuid(),
        prompt: cleanPrompt,
        count,
        accountIds: source?.kind === 'accounts' ? selectedAccounts : [],
        ...(source?.kind === 'api' ? { apiProfile: source.profile } : {}),
        ...(source?.kind === 'cc-switch'
          ? {
              ccSwitchSource: {
                name: source.provider.name,
                credential: source.provider.credential,
                ...(source.format ? { format: source.format } : {})
              }
            }
          : {}),
        ...(model ? { model } : {}),
        aspectRatio,
        quality,
        ...(referenceImages.length > 0 ? { referenceImages } : {}),
        rotateOnQuota: source?.kind === 'accounts' && selectedAccounts.length > 1 && rotation
      })
      if (mounted.current) {
        setJobId(created.id)
        useImageStudioDraft.setState({ prompt: '', referenceImages: [] })
        void refreshJobs()
      }
    } catch (cause) {
      if (mounted.current) {
        setError(displayToolError(cause))
      }
    } finally {
      if (mounted.current) {
        setSubmitting(false)
      }
    }
  }

  const handleDeleteJob = async (id: string) => {
    if (!api) {
      return
    }
    try {
      await api.imageDeleteJob(id)
      if (jobId === id) {
        setJobId(null)
      }
      await refreshJobs()
      toast.success('已删除该生图批次')
    } catch (cause) {
      toast.error(displayToolError(cause))
    }
  }

  return (
    <div className="flex h-full min-h-0 flex-1 flex-col bg-background text-foreground">
      <header className="flex h-11 shrink-0 items-center justify-between border-b border-border/60 px-3">
        <div className="flex items-center gap-2">
          <Button type="button" variant="ghost" size="icon-sm" onClick={closePage} title="返回">
            <ArrowLeft className="size-4" />
          </Button>
          <Sparkles className="size-4 text-primary" />
          <span className="text-sm font-semibold">生图工作台</span>
          {working ? (
            <span className="rounded-full bg-primary/15 px-2 py-0.5 text-[11px] font-medium text-primary">
              队列运行中
            </span>
          ) : null}
        </div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="h-7 gap-1 text-xs"
          onClick={() => {
            setJobId(null)
            useImageStudioDraft.setState({ prompt: '', referenceImages: [] })
          }}
        >
          <Plus className="size-3.5" />
          新建创作
        </Button>
      </header>

      <div className="flex min-h-0 flex-1 overflow-hidden">
        <ImageStudioHistorySidebar
          jobs={filteredJobs}
          totalCount={jobs?.length ?? 0}
          activeJobId={activeJob?.id}
          searchQuery={searchQuery}
          onSearchChange={setSearchQuery}
          onSelectJob={setJobId}
          onDeleteJob={(id) => void handleDeleteJob(id)}
        />

        <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
          <div className="scrollbar-sleek min-h-0 flex-1 overflow-y-auto">
            {activeJob ? (
              <StudioJob
                job={activeJob}
                stopping={stopping === activeJob.id}
                onStop={() => {
                  if (!api) {
                    return
                  }
                  setStopping(activeJob.id)
                  void api.imageCancel(activeJob.id).then(refreshJobs)
                }}
                onDelete={() => void handleDeleteJob(activeJob.id)}
                onReusePrompt={(item) => {
                  useImageStudioDraft.setState({
                    prompt: item.prompt,
                    count: item.count,
                    ...(item.model ? { model: item.model } : {}),
                    ...(item.aspectRatio ? { aspectRatio: item.aspectRatio } : {}),
                    ...(item.quality ? { quality: item.quality } : {})
                  })
                  toast.success('已填入提示词与参数')
                }}
                onUseAsReference={(ref) => {
                  const cur = useImageStudioDraft.getState().referenceImages
                  if (cur.length >= MAX_STUDIO_REFERENCE_IMAGES) {
                    toast.info(`最多添加 ${MAX_STUDIO_REFERENCE_IMAGES} 张参考图`)
                    return
                  }
                  useImageStudioDraft.setState({ referenceImages: [...cur, ref] })
                }}
              />
            ) : (
              <div className="flex h-full flex-col items-center justify-center gap-2 px-6 text-center">
                <div className="flex size-12 items-center justify-center rounded-2xl border border-border/70 bg-muted/30">
                  <Sparkles className="size-6 text-primary" />
                </div>
                <h2 className="text-base font-semibold">开始你的图片创作</h2>
                <p className="max-w-md text-xs text-muted-foreground">
                  支持 Codex 多账号、Antigravity 多账号、所有已配置 API
                  渠道及自定义接口；支持拖拽或粘贴参考图、多批次后台排队。
                </p>
              </div>
            )}
          </div>

          <ImageStudioComposer
            accounts={accounts}
            accountsLoading={accountsLoading}
            accountsError={accountsError}
            refreshAccounts={refreshAccounts}
            profiles={profiles}
            profilesLoading={profilesLoading}
            profilesError={profilesError}
            refreshProfiles={refreshProfiles}
            ccProviders={ccProviders}
            refreshCcProviders={refreshCcProviders}
            modelChoices={modelChoices}
            sourceReady={sourceReady}
            working={working}
            submitting={submitting}
            error={error}
            onAddReferenceFiles={addReferenceFiles}
            onSubmit={submit}
          />
        </div>
      </div>
    </div>
  )
}
