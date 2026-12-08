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
  type ImageStudioJob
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
import { imageStudioModelOptions } from './image-studio-model-options'
import { readFileAsReference } from './image-studio-reference-images'
import { filterImageStudioJobs } from './image-studio-job-search'

export default function ImageStudioPage() {
  const t = useTranslate()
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

  const filteredJobs = useMemo(() => filterImageStudioJobs(jobs, searchQuery), [jobs, searchQuery])

  const activeJob = jobs?.find((entry) => entry.id === jobId) ?? jobs?.[0]
  const working = jobs?.some(isImageJobActive) ?? false

  const modelChoices = useMemo(
    () => imageStudioModelOptions(source, selectedProfile),
    [source, selectedProfile]
  )

  const refreshAccounts = useCallback(async (): Promise<void> => {
    if (!api) {
      return
    }
    const ticket = ++latestAccounts.current
    setAccountsLoading(true)
    setAccountsError(null)
    return (async () => {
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
    })()
      .catch((cause: unknown) => {
        if (mounted.current && ticket === latestAccounts.current) {
          setAccountsError(displayToolError(cause))
        }
      })
      .finally(() => {
        if (mounted.current && ticket === latestAccounts.current) {
          setAccountsLoading(false)
        }
      })
  }, [api, mounted])

  const refreshProfiles = useCallback(async (): Promise<void> => {
    if (!api) {
      return
    }
    setProfilesLoading(true)
    setProfilesError(null)
    return (async () => {
      const next = await api.imageApiProfiles()
      if (mounted.current) {
        setProfiles(next)
      }
    })()
      .catch((cause: unknown) => {
        if (mounted.current) {
          setProfilesError(displayToolError(cause))
        }
      })
      .finally(() => {
        if (mounted.current) {
          setProfilesLoading(false)
        }
      })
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
    return installWindowVisibilityInterval({
      run: () => {
        void refreshJobs()
      },
      intervalMs: 1200,
      slowWhileUnfocused: true
    })
  }, [refreshJobs, working])

  const addReferenceFiles = async (files: FileList | File[]) => {
    const list = Array.from(files).filter((f) => f.type.startsWith('image/'))
    if (list.length === 0) {
      return
    }
    const current = useImageStudioDraft.getState().referenceImages
    const room = MAX_STUDIO_REFERENCE_IMAGES - current.length
    if (room <= 0) {
      toast.info(
        t(
          'auto.components.tavro.tools.ImageStudioPage.bad8522ba0',
          'Add up to {{value0}} reference images',
          { value0: MAX_STUDIO_REFERENCE_IMAGES }
        )
      )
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
    return (async () => {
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
    })()
      .catch((cause: unknown) => {
        if (mounted.current) {
          setError(displayToolError(cause))
        }
      })
      .finally(() => {
        if (mounted.current) {
          setSubmitting(false)
        }
      })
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
      toast.success(
        t(
          'auto.components.tavro.tools.ImageStudioPage.5aae71d31b',
          'Image generation batch deleted'
        )
      )
    } catch (cause) {
      toast.error(displayToolError(cause))
    }
  }

  return (
    <div className="flex h-full min-h-0 flex-1 flex-col bg-background text-foreground">
      <header className="flex h-11 shrink-0 items-center justify-between border-b border-border/60 px-3">
        <div className="flex items-center gap-2">
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            onClick={closePage}
            title={t('auto.components.tavro.tools.ImageStudioPage.275fef142c', 'Back')}
          >
            <ArrowLeft className="size-4" />
          </Button>
          <Sparkles className="size-4 text-primary" />
          <span className="text-sm font-semibold">
            {t('auto.components.tavro.tools.ImageStudioPage.5f9b5124af', 'Image studio')}
          </span>
          {working ? (
            <span className="rounded-full bg-primary/15 px-2 py-0.5 text-[11px] font-medium text-primary">
              {t('auto.components.tavro.tools.ImageStudioPage.57114d85c8', 'Queue running')}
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
          {t('auto.components.tavro.tools.ImageStudioPage.d8f1dd9a26', 'New creation')}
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
                  toast.success(
                    t(
                      'auto.components.tavro.tools.ImageStudioPage.473a6753d8',
                      'Prompt and settings restored'
                    )
                  )
                }}
                onUseAsReference={(ref) => {
                  const cur = useImageStudioDraft.getState().referenceImages
                  if (cur.length >= MAX_STUDIO_REFERENCE_IMAGES) {
                    toast.info(
                      t(
                        'auto.components.tavro.tools.ImageStudioPage.bad8522ba0',
                        'Add up to {{value0}} reference images',
                        { value0: MAX_STUDIO_REFERENCE_IMAGES }
                      )
                    )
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
                <h2 className="text-base font-semibold">
                  {t(
                    'auto.components.tavro.tools.ImageStudioPage.53f69c42aa',
                    'Create your first image'
                  )}
                </h2>
                <p className="max-w-md text-xs text-muted-foreground">
                  {t(
                    'auto.components.tavro.tools.ImageStudioPage.52533002a3',
                    'Use Codex and Antigravity accounts, configured API providers, or custom APIs. Drop or paste reference images and queue batches in the background.'
                  )}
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
import { installWindowVisibilityInterval } from '@/lib/window-activity/window-visibility-interval'
import { useTranslate } from '@/i18n/use-translate'
