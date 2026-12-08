import { useDeferredValue, useEffect, useState, type FormEvent } from 'react'
import { ArrowLeft, BookOpen, FolderOpen, Plus, Search } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue
} from '@/components/ui/select'
import { useMountedRef } from '@/hooks/useMountedRef'
import { useAppStore } from '@/store/index'
import { cn } from '@/lib/class-names'
import { useTranslate } from '@/i18n/use-translate'
import { createNonSecureContextUuid as createBrowserUuid } from '../../../../shared/identifiers/non-secure-context-uuid'
import { lazyZodSchema } from '../../../../shared/schema/lazy-zod-schema'
import {
  KNOWLEDGE_MAX_QUERY_LENGTH,
  KNOWLEDGE_RECENT_LIMIT,
  knowledgeCardType,
  type KnowledgeCardDetails,
  type KnowledgeCardSummary,
  type KnowledgeSaveInput,
  type KnowledgeSearchResult
} from '../../../../shared/tavro-tools/knowledge-contract'

import { KnowledgeReading } from './KnowledgeReading'
import { KnowledgeEditor } from './KnowledgeEditor'
import { displayToolError } from './tavro-tool-error-message'
import { knowledgeTypeLabel } from './tavro-tool-labels'

const visibleTypes = lazyZodSchema(() => knowledgeCardType.exclude(['memory']))

export default function KnowledgePage() {
  const t = useTranslate()
  const api = window.api?.tavroTools
  const mounted = useMountedRef()
  const closePage = useAppStore((state) => state.closeTavroToolsPage)
  const [query, setQuery] = useState('')
  const terms = useDeferredValue(query)
  const [type, setType] = useState<KnowledgeCardSummary['type']>()
  const [result, setResult] = useState<KnowledgeSearchResult | null>(null)
  const [listError, setListError] = useState<string | null>(null)
  const [detailError, setDetailError] = useState<string | null>(null)
  const [version, setVersion] = useState(0)
  const refresh = () => setVersion((current) => current + 1)
  const [selected, setSelected] = useState<string | null>(null)
  const [detail, setDetail] = useState<KnowledgeCardDetails | null>(null)
  const card = detail?.id === selected ? detail : null
  const [draft, setDraft] = useState<KnowledgeSaveInput | null>(null)
  const [saving, setSaving] = useState(false)
  const [importing, setImporting] = useState(false)

  useEffect(() => {
    if (!api) {
      return
    }
    let current = true
    void api.knowledgeSearch({ query: terms, type }).then(
      (response) => {
        if (current) {
          setResult(response)
          setListError(null)
        }
      },
      (error: unknown) => {
        if (current) {
          setListError(displayToolError(error))
        }
      }
    )
    return () => {
      current = false
    }
  }, [api, terms, type, version])

  useEffect(() => {
    if (!api || !selected) {
      return
    }
    let current = true
    void api.knowledgeRead(selected).then(
      (response) => {
        if (current) {
          setDetail(response)
        }
      },
      (error: unknown) => {
        if (current) {
          setDetailError(displayToolError(error))
        }
      }
    )
    return () => {
      current = false
    }
  }, [api, selected])

  const save = async (event: FormEvent): Promise<void> => {
    event.preventDefault()
    if (!api || !draft || saving) {
      return
    }
    setSaving(true)
    setDetailError(null)
    return (async () => {
      const saved = await api.knowledgeSave(draft)
      if (!mounted.current) {
        return
      }
      setDetail(saved)
      setSelected(saved.id)
      setDraft(null)
      refresh()
    })()
      .catch((error: unknown) => {
        if (mounted.current) {
          setDetailError(displayToolError(error))
        }
      })
      .finally(() => {
        if (mounted.current) {
          setSaving(false)
        }
      })
  }

  const importCards = async (): Promise<void> => {
    if (!api || importing) {
      return
    }
    setImporting(true)
    return (async () => {
      const imported = await api.knowledgeImport()
      if (mounted.current && imported) {
        toast.success(
          t(
            'tavroTools.notes.importResult',
            'Imported {{imported}} notes; {{existing}} already present.',
            {
              imported: imported.imported,
              existing: imported.alreadyPresent
            }
          )
        )
        refresh()
      }
    })()
      .catch((error: unknown) => {
        if (mounted.current) {
          toast.error(displayToolError(error))
        }
      })
      .finally(() => {
        if (mounted.current) {
          setImporting(false)
        }
      })
  }

  const showDetail = Boolean(selected || draft)
  return (
    <section
      className="@container flex h-full min-h-0 min-w-0 flex-1 flex-col"
      aria-label={t('tavroTools.knowledge', 'Knowledge')}
    >
      <header className="flex min-h-12 shrink-0 flex-wrap items-center gap-2 border-b border-border/60 px-4 py-2">
        <Button
          variant="ghost"
          className="min-h-9 text-sm [&_svg]:size-5"
          onClick={closePage}
          disabled={saving || importing || Boolean(draft)}
        >
          <ArrowLeft /> {t('tavroTools.backToWorkspace', 'Back to workspace')}
        </Button>
        <BookOpen className="size-5 text-muted-foreground" aria-hidden />
        <h1 className="text-sm font-semibold">{t('tavroTools.knowledge', 'Knowledge')}</h1>
        {result ? (
          <span className="text-xs text-muted-foreground">
            {t('tavroTools.notes.total', '{{total}} notes', { total: result.total })}
          </span>
        ) : null}
        <div className="ml-auto flex items-center gap-2">
          <Button
            variant="ghost"
            className="min-h-9 text-sm [&_svg]:size-5"
            disabled={!api || importing || Boolean(draft)}
            onClick={() => void importCards()}
          >
            <FolderOpen />
            {importing
              ? t('tavroTools.notes.importing', 'Importing')
              : t('tavroTools.notes.importLegacy', 'Import previous library')}
          </Button>
          <Button
            variant="outline"
            className="min-h-9 text-sm [&_svg]:size-5"
            disabled={!api || importing || Boolean(draft)}
            onClick={() => {
              setDetailError(null)
              setDraft({
                id: `kc_${createBrowserUuid()}`,
                expectedRevision: 0,
                title: '',
                body: ''
              })
            }}
          >
            <Plus />
            {t('tavroTools.notes.add', 'Add note')}
          </Button>
        </div>
      </header>
      {!api ? (
        <p role="status" className="px-4 py-4 text-sm text-muted-foreground">
          {t('tavroTools.notes.desktopOnly', 'Knowledge runs locally in the Tavro desktop app.')}
        </p>
      ) : (
        <div className="flex min-h-0 flex-1">
          <aside
            className={cn(
              'min-h-0 w-full shrink-0 flex-col @2xl:flex @2xl:w-80 @2xl:border-r @2xl:border-border',
              showDetail ? 'hidden' : 'flex'
            )}
            aria-label={t('tavroTools.notes.index', 'Card index')}
          >
            <div className="space-y-2 border-b border-border px-3 py-3">
              <div className="relative">
                <Search
                  className="pointer-events-none absolute left-2.5 top-2.5 size-4 text-muted-foreground"
                  aria-hidden
                />
                <Input
                  aria-label={t(
                    'tavroTools.notes.searchRecent',
                    'Search the latest {{limit}} cards',
                    { limit: KNOWLEDGE_RECENT_LIMIT }
                  )}
                  inset="leadingIcon"
                  placeholder={t(
                    'tavroTools.notes.searchRecent',
                    'Search the latest {{limit}} cards',
                    { limit: KNOWLEDGE_RECENT_LIMIT }
                  )}
                  value={query}
                  maxLength={KNOWLEDGE_MAX_QUERY_LENGTH}
                  onChange={(event) => setQuery(event.target.value)}
                />
              </div>
              <Select
                value={type ?? 'all'}
                onValueChange={(value) =>
                  setType(value === 'all' ? undefined : visibleTypes.parse(value))
                }
              >
                <SelectTrigger aria-label={t('tavroTools.notes.type', 'Knowledge type')}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">{t('tavroTools.notes.allTypes', 'All types')}</SelectItem>
                  {visibleTypes.options.map((option) => (
                    <SelectItem key={option} value={option}>
                      {knowledgeTypeLabel(t, option)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="scrollbar-sleek flex-1 overflow-auto">
              {listError ? (
                <p role="alert" className="px-3 py-4 text-sm text-destructive">
                  {listError}
                </p>
              ) : null}
              {!listError && (!result || !result.cards.length) ? (
                <p role="status" className="px-3 py-4 text-sm text-muted-foreground">
                  {!result
                    ? t('tavroTools.notes.loading', 'Loading knowledge…')
                    : result.total === 0
                      ? t(
                          'tavroTools.notes.empty',
                          'No notes yet. Add one or import a previous knowledge index.'
                        )
                      : t('tavroTools.notes.noMatches', 'No matching cards in the recent index.')}
                </p>
              ) : null}
              {result?.cards.map((item) => (
                <div
                  key={item.id}
                  data-current={selected === item.id || undefined}
                  className="border-b border-border p-1 data-[current=true]:bg-accent"
                >
                  <Button
                    id={`knowledge-row-${item.id}`}
                    variant="ghost-inset"
                    className="h-auto w-full justify-start"
                    aria-pressed={selected === item.id}
                    onClick={() => {
                      setDetailError(null)
                      setSelected(item.id)
                    }}
                    disabled={Boolean(draft)}
                  >
                    <span className="flex min-w-0 flex-1 flex-col gap-1 text-left">
                      <span className="truncate">{item.title}</span>
                      <span className="truncate text-xs font-normal text-muted-foreground">
                        {knowledgeTypeLabel(t, item.type)} · {item.snippet}
                      </span>
                    </span>
                  </Button>
                </div>
              ))}
            </div>
          </aside>
          <section
            className={cn(
              'scrollbar-sleek min-w-0 flex-1 overflow-auto @2xl:block',
              !showDetail && 'hidden'
            )}
            aria-label={t('tavroTools.notes.reader', 'Reading and editing')}
          >
            {showDetail && !draft ? (
              <Button
                variant="ghost"
                size="sm"
                className="m-3 @2xl:hidden"
                onClick={() => {
                  setSelected(null)
                  setDetailError(null)
                  requestAnimationFrame(() =>
                    document.getElementById(`knowledge-row-${selected}`)?.focus()
                  )
                }}
              >
                <ArrowLeft />
                {t('tavroTools.notes.backToIndex', 'Back to index')}
              </Button>
            ) : null}
            {draft ? (
              <KnowledgeEditor
                draft={draft}
                saving={saving}
                error={detailError}
                onChange={setDraft}
                onSubmit={(event) => void save(event)}
                onCancel={() => {
                  setDraft(null)
                  setDetailError(null)
                }}
              />
            ) : card ? (
              <KnowledgeReading
                key={`${card.id}:${card.revision}`}
                card={card}
                onEdit={() => {
                  setDetailError(null)
                  setDraft({
                    id: card.id,
                    expectedRevision: card.revision,
                    title: card.title,
                    body: card.body
                  })
                }}
              />
            ) : (
              <p
                role={detailError ? 'alert' : 'status'}
                className={cn(
                  'px-5 py-6 text-sm',
                  detailError ? 'text-destructive' : 'text-muted-foreground'
                )}
              >
                {detailError ??
                  (selected
                    ? t('tavroTools.notes.loadingCard', 'Loading card…')
                    : t('tavroTools.notes.chooseCard', 'Choose a card to read.'))}
              </p>
            )}
          </section>
        </div>
      )}
    </section>
  )
}
