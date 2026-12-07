import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import { ArrowLeft, Image as ImageIcon, Send } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue
} from '@/components/ui/select'
import { Textarea } from '@/components/ui/textarea'
import { useAppStore } from '@/store/index'
import { useMountedRef } from '@/hooks/useMountedRef'
import { useTranslate } from '@/i18n/use-translate'
import { createNonSecureContextUuid as createBrowserUuid } from '../../../../shared/identifiers/non-secure-context-uuid'
import {
  MAX_STUDIO_IMAGES,
  MAX_STUDIO_PROMPT_LENGTH,
  type ImageStudioAccount,
  type ImageStudioJob
} from '../../../../shared/dravion-tools/image-studio-contract'

import { isImageJobActive, StudioJob } from './ImageStudioResults'
import { displayToolError } from './dravion-tool-error-message'
import { imageJobLabel } from './dravion-tool-labels'
import { ImageStudioSourcePicker } from './ImageStudioSourcePicker'
import { useImageStudioDraft } from './image-studio-draft'
import type { ImageApiProfile } from '../../../../shared/dravion-tools/image-api-contract'

const counts = Array.from({ length: MAX_STUDIO_IMAGES }, (_, index) => index + 1)

export default function ImageStudioPage() {
  const t = useTranslate()
  const api = window.api?.dravionTools
  const mounted = useMountedRef()
  const closePage = useAppStore((state) => state.closeDravionToolsPage)
  const [accounts, setAccounts] = useState<ImageStudioAccount[] | null>(null)
  const [accountsLoading, setAccountsLoading] = useState(true)
  const [accountsError, setAccountsError] = useState<string | null>(null)
  const { source, model, prompt, count, rotation } = useImageStudioDraft()
  const selectedAccounts = source?.kind === 'accounts' ? source.accountIds : []
  const apiProfile = source?.kind === 'api' ? source.profile : null
  const [profiles, setProfiles] = useState<ImageApiProfile[]>([])
  const [profilesLoading, setProfilesLoading] = useState(true)
  const [profilesError, setProfilesError] = useState<string | null>(null)
  const selectedProfile = profiles.find((entry) => entry.id === apiProfile?.id)
  const sourceReady =
    source?.kind === 'accounts'
      ? !accountsLoading &&
        !accountsError &&
        selectedAccounts.length > 0 &&
        selectedAccounts.every((id) =>
          accounts?.some((account) => account.id === id && account.ready)
        )
      : source?.kind === 'api' &&
        !profilesLoading &&
        !profilesError &&
        Boolean(selectedProfile && selectedProfile.revision === apiProfile?.revision)
  const [jobs, setJobs] = useState<ImageStudioJob[] | null>(null)
  const [jobId, setJobId] = useState<string>()
  const job = jobs?.find((entry) => entry.id === jobId) ?? jobs?.[0]
  const working = jobs?.some(isImageJobActive) ?? false
  const [error, setError] = useState<string | null>(null)
  const [stopping, setStopping] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const latestJobs = useRef(0)
  const latestAccounts = useRef(0)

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
    } catch (cause) {
      if (!mounted.current || ticket !== latestAccounts.current) {
        return
      }
      setAccountsError(displayToolError(cause))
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
  }, [refreshAccounts, refreshJobs, refreshProfiles])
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

  const submit = async (event: FormEvent): Promise<void> => {
    event.preventDefault()
    if (!api || submitting || working || !prompt.trim() || !sourceReady) {
      return
    }
    setSubmitting(true)
    setError(null)
    const effectiveModel = model ?? selectedProfile?.model
    try {
      const next = await api.imageStart({
        id: createBrowserUuid(),
        accountIds: selectedAccounts,
        ...(apiProfile ? { apiProfile } : {}),
        ...(effectiveModel ? { model: effectiveModel } : {}),
        prompt,
        count,
        rotateOnQuota: source?.kind === 'accounts' && rotation
      })
      if (!mounted.current) {
        return
      }
      latestJobs.current++
      setJobId(next.id)
      setJobs((current) => [next, ...(current ?? []).filter((entry) => entry.id !== next.id)])
      useImageStudioDraft.setState({ prompt: '' })
      void refreshJobs()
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

  const stop = async (id: string): Promise<void> => {
    setStopping(id)
    setError(null)
    try {
      await api?.imageCancel(id)
      if (mounted.current) {
        void refreshJobs()
      }
    } catch (cause) {
      if (!mounted.current) {
        return
      }
      setError(displayToolError(cause))
      setStopping(null)
    }
  }

  return (
    <section
      className="@container flex h-full min-h-0 min-w-0 flex-1 flex-col"
      aria-label={t('dravionTools.imageStudio', 'Image studio')}
    >
      <header className="flex min-h-12 shrink-0 flex-wrap items-center gap-2 border-b border-border/60 px-4 py-2">
        <Button variant="ghost" className="min-h-9 text-sm" onClick={closePage}>
          <ArrowLeft /> {t('dravionTools.backToWorkspace', 'Back to workspace')}
        </Button>
        <ImageIcon className="size-5 text-muted-foreground" aria-hidden />
        <h1 className="text-sm font-semibold">{t('dravionTools.imageStudio', 'Image studio')}</h1>
      </header>
      {api ? (
        <>
          <div className="scrollbar-sleek flex min-h-0 flex-1 flex-col overflow-y-auto @2xl:overflow-hidden">
            <ImageStudioSourcePicker
              accounts={accounts}
              accountsLoading={accountsLoading}
              accountsError={accountsError}
              refreshAccounts={refreshAccounts}
              profiles={profiles}
              profilesLoading={profilesLoading}
              profilesError={profilesError}
              refreshProfiles={refreshProfiles}
              sourceReady={sourceReady}
            />
            <div className="flex min-h-96 flex-1 flex-col @2xl:min-h-0 @2xl:flex-row">
              {jobs?.length ? (
                <nav
                  className="scrollbar-sleek max-h-28 shrink-0 overflow-auto border-b border-border @2xl:h-full @2xl:max-h-none @2xl:w-60 @2xl:border-r @2xl:border-b-0"
                  aria-label={t('dravionTools.image.batches', 'Image batches')}
                >
                  {jobs.map((entry) => (
                    <div
                      key={entry.id}
                      data-current={job?.id === entry.id || undefined}
                      className="border-b border-border p-1 data-[current=true]:bg-accent"
                    >
                      <Button
                        variant="ghost-inset"
                        aria-pressed={job?.id === entry.id}
                        className="h-auto min-h-11 w-full justify-start text-sm"
                        onClick={() => setJobId(entry.id)}
                      >
                        <span className="flex min-w-0 flex-1 flex-col gap-1 text-left">
                          <span className="truncate">{entry.prompt}</span>
                          <span className="text-xs font-normal text-muted-foreground">
                            {imageJobLabel(t, entry.state)} · {entry.images.length}/{entry.count}
                          </span>
                        </span>
                      </Button>
                    </div>
                  ))}
                </nav>
              ) : null}
              <div className="scrollbar-sleek min-h-0 min-w-0 flex-1 overflow-auto">
                {job ? (
                  <StudioJob
                    key={job.id}
                    job={job}
                    onStop={() => void stop(job.id)}
                    stopping={stopping === job.id}
                  />
                ) : (
                  <p role="status" className="px-5 py-5 text-sm text-muted-foreground">
                    {jobs
                      ? t('dravionTools.image.empty', 'Generated images will appear here.')
                      : t('dravionTools.image.loading', 'Loading image batches…')}
                  </p>
                )}
              </div>
            </div>
          </div>
          <form
            onSubmit={(event) => void submit(event)}
            className="shrink-0 border-t border-border px-4 py-3"
          >
            <div className="mx-auto max-w-3xl space-y-2">
              {error ? (
                <p role="alert" className="text-sm text-destructive">
                  {error}
                </p>
              ) : null}
              <Textarea
                aria-label={t('dravionTools.image.prompt', 'Image description')}
                className="max-h-40 min-h-16 resize-y"
                placeholder={t(
                  'dravionTools.image.promptPlaceholder',
                  'Describe the image you want, including the aspect ratio if needed.'
                )}
                maxLength={MAX_STUDIO_PROMPT_LENGTH}
                value={prompt}
                onChange={(event) => useImageStudioDraft.setState({ prompt: event.target.value })}
              />
              <div className="flex flex-wrap items-center gap-2.5">
                <Select
                  value={String(count)}
                  onValueChange={(value) => useImageStudioDraft.setState({ count: Number(value) })}
                >
                  <SelectTrigger
                    aria-label={t('dravionTools.image.count', 'Number of images')}
                    className="min-h-9 text-sm"
                  >
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {counts.map((number) => (
                      <SelectItem key={number} value={String(number)}>
                        {t('dravionTools.image.imageCount', '{{count}} images', { count: number })}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                {source?.kind === 'accounts' && selectedAccounts.length > 1 ? (
                  <label className="flex min-h-9 items-center gap-2 text-sm text-muted-foreground">
                    <Checkbox
                      checked={rotation}
                      onCheckedChange={(checked) =>
                        useImageStudioDraft.setState({ rotation: checked === true })
                      }
                    />
                    {t(
                      'dravionTools.image.rotateOnQuota',
                      'Use the next account when quota is exhausted'
                    )}
                  </label>
                ) : null}
                {!sourceReady ? (
                  <span className="text-sm text-muted-foreground">
                    {t('dravionTools.image.chooseSource', 'Choose an account or API')}
                  </span>
                ) : null}
                <Button
                  type="submit"
                  className="ml-auto min-h-10 text-sm"
                  disabled={submitting || working || !sourceReady || !prompt.trim()}
                >
                  <Send />
                  {submitting
                    ? t('dravionTools.image.submitting', 'Submitting')
                    : t('dravionTools.image.generate', 'Generate')}
                </Button>
              </div>
            </div>
          </form>
        </>
      ) : (
        <p role="status" className="px-4 py-4 text-sm text-muted-foreground">
          {t(
            'dravionTools.image.desktopOnly',
            'Image studio requires the Tavro desktop app and local Codex.'
          )}
        </p>
      )}
    </section>
  )
}
