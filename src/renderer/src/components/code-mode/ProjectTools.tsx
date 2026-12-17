import { useEffect, useRef, useState } from 'react'
import { ChevronRight, ChevronDown, Loader2, Search } from 'lucide-react'
import { Tree } from '@/vendor/openidea/ui/Tree'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { FileTypeIcon, FolderIcon } from '@/components/icons/FileTypeIcon'
import { useTranslate } from '@/i18n/use-translate'
import { assertWorkbenchRelativePath } from '../../../../shared/code-workbench/workbench-protocol'
import type { ProjectFiles } from './project-runtime-operations'
import type { Documents, Location } from './openidea-documents'
import { toast } from 'sonner'

type Entry = {
  path: string
  name: string
  isDirectory: boolean
}
const key = (node: Entry) => node.path
const label = (node: Entry) => node.name
const directory = (node: Entry) => node.isDirectory
const sortEntries = (a: Entry, b: Entry) =>
  Number(b.isDirectory) - Number(a.isDirectory) ||
  a.name.localeCompare(b.name, undefined, { numeric: true })

type ToolProps = {
  files: ProjectFiles
  open: Documents['open']
  revision: number
}

export function ProjectTree({
  files,
  open,
  expanded,
  onExpandedChange,
  selected,
  revision,
  name
}: ToolProps & {
  name: string
  expanded: ReadonlySet<string>
  onExpandedChange: (next: Set<string>) => void
  selected: string | undefined
}): React.JSX.Element {
  const t = useTranslate()
  const [query, setQuery] = useState('')
  const [entries, setEntries] = useState(new Map<string, Entry[]>())
  const cache = useRef(new Map<string, Entry[]>())
  useEffect(() => {
    cache.current.clear()
  }, [files, revision])
  const [error, setError] = useState('')
  const [retry, setRetry] = useState(0)
  useEffect(() => {
    const controller = new AbortController()
    const signal = controller.signal
    setError('')
    async function load(parent: string): Promise<void> {
      let items = cache.current.get(parent)
      if (!items) {
        const rows = await files.request('readDirectory', { path: parent }, signal)
        if (signal.aborted) {
          return
        }
        items = rows
          .filter((row) => row.name !== '.git' && !row.isSymlink)
          .map((row) => {
            if (!row.name || row.name.includes('/')) {
              throw new Error(
                t('codeMode.outsideProject', 'The path is outside the opened project.')
              )
            }
            const path = parent ? `${parent}/${row.name}` : row.name
            assertWorkbenchRelativePath(path)
            return { ...row, path }
          })
          .sort(sortEntries)
        cache.current.set(parent, items)
        setEntries(new Map(cache.current))
      }
      for (const item of items) {
        if (signal.aborted) {
          return
        }
        if (item.isDirectory && expanded.has(item.path)) {
          await load(item.path)
        }
      }
    }
    void load('').catch((reason: unknown) => {
      if (!signal.aborted) {
        setError(reason instanceof Error ? reason.message : String(reason))
      }
    })
    return () => controller.abort()
  }, [files, expanded, revision, retry, t])
  return (
    <>
      <div className="flex h-10 shrink-0 items-center px-3 text-sm font-medium">
        <span className="truncate">{name}</span>
      </div>
      <div className="px-2 pb-2">
        <Input
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          aria-label={t('codeMode.filter', 'Filter tree')}
          placeholder={t('codeMode.filter', 'Filter tree')}
          className="h-8 text-xs"
          onKeyDown={(event) => {
            if (event.key === 'Escape') {
              setQuery('')
            }
          }}
        />
      </div>
      {error ? (
        <div role="alert" className="p-2 text-xs break-all text-destructive">
          {error}
          <Button variant="ghost" size="sm" onClick={() => setRetry((value) => value + 1)}>
            {t('codeMode.retry', 'Retry')}
          </Button>
        </div>
      ) : null}
      {!entries.has('') && !error ? (
        <Loader2 className="m-3 size-4 animate-spin motion-reduce:animate-none" />
      ) : null}
      {entries.get('')?.length === 0 ? (
        <p className="p-3 text-xs text-muted-foreground">{t('codeMode.empty', 'Empty folder')}</p>
      ) : null}
      <Tree
        roots={entries.get('') ?? []}
        getKey={key}
        getLabel={label}
        label={t('codeMode.project', 'Project')}
        isExpandable={directory}
        expanded={expanded}
        selected={selected}
        onExpandedChange={onExpandedChange}
        getChildren={(node) => entries.get(node.path)}
        query={query}
        onActivate={(node, preview) => open(node.path, preview)}
        renderRow={(node, expanded, loading) =>
          loading ? (
            <Loader2 className="size-4 animate-spin motion-reduce:animate-none" />
          ) : (
            <>
              {node.isDirectory ? (
                <>
                  {expanded ? (
                    <ChevronDown className="size-3.5 shrink-0" />
                  ) : (
                    <ChevronRight className="size-3.5 shrink-0" />
                  )}
                  <FolderIcon
                    folderPath={node.path}
                    open={expanded}
                    className="size-4 shrink-0 text-muted-foreground"
                  />
                </>
              ) : (
                <FileTypeIcon filePath={node.path} className="ml-5 size-4 shrink-0" />
              )}
              <span className="truncate">{node.name}</span>
            </>
          )
        }
      />
    </>
  )
}

const SEARCH_DELAY = 180
const RESULT_LIMIT = 200
type Hit = { path: string; location?: Location; preview?: string }
export function ProjectSearch({
  tool,
  files,
  open,
  onExit,
  replace,
  revision
}: ToolProps & {
  tool: 'files' | 'text'
  replace: Documents['replace']
  onExit: () => void
}): React.JSX.Element {
  const t = useTranslate()
  const [query, setQuery] = useState('')
  const [replacement, setReplacement] = useState('')
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState<{ hits: Hit[]; truncated: boolean; error?: string }>()
  const [index, setIndex] = useState(0)
  const label =
    tool === 'files' ? t('codeMode.files', 'Go to file') : t('codeMode.text', 'Find in files')
  useEffect(() => {
    if (!query) {
      return
    }
    const controller = new AbortController()
    const signal = controller.signal
    const run = async (): Promise<void> => {
      if (tool === 'files') {
        const { files: paths, truncated } = await files.request(
          'searchFiles',
          { query, limit: RESULT_LIMIT },
          signal
        )
        if (!signal.aborted) {
          setResult({
            hits: paths.map((path) => ({ path: path.replaceAll('\\', '/') })),
            truncated
          })
        }
        return
      }
      const data = await files.request('searchText', { query, maxResults: RESULT_LIMIT }, signal)
      const hits = data.files.flatMap((file) =>
        file.matches.map((match) => ({
          path: file.relativePath.replaceAll('\\', '/'),
          location: match,
          preview: match.lineContent.trim()
        }))
      )
      if (!signal.aborted) {
        setResult({ hits, truncated: data.truncated })
      }
    }
    const timer = setTimeout(() => {
      void run().catch((error: unknown) => {
        if (!signal.aborted) {
          setResult({
            hits: [],
            truncated: false,
            error: error instanceof Error ? error.message : String(error)
          })
        }
      })
    }, SEARCH_DELAY)
    return () => {
      clearTimeout(timer)
      controller.abort()
    }
  }, [files, query, tool, revision])
  const jump = (hit: Hit) => {
    open(hit.path, false, hit.location)
  }
  return (
    <>
      <div className="flex h-10 shrink-0 items-center gap-2 px-3 text-sm font-medium">
        <Search className="size-4" />
        {label}
      </div>
      <div className="px-2 pb-2">
        <Input
          autoFocus
          value={query}
          onChange={(event) => {
            setQuery(event.target.value)
            setIndex(0)
            setResult(undefined)
          }}
          maxLength={4096}
          aria-label={label}
          placeholder={label}
          className="h-8 text-xs"
          onKeyDown={(event) => {
            if (event.nativeEvent.isComposing) {
              return
            }
            if (event.key === 'Escape') {
              onExit()
              return
            }
            if (!result?.hits.length) {
              return
            }
            if (event.key === 'Enter' && result.hits[index]) {
              event.preventDefault()
              jump(result.hits[index])
            }
            if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
              event.preventDefault()
              const next =
                (index + (event.key === 'ArrowDown' ? 1 : -1) + result.hits.length) %
                result.hits.length
              setIndex(next)
              document.getElementById(`tcode-hit-${next}`)?.scrollIntoView({ block: 'nearest' })
            }
          }}
        />
      </div>
      {tool === 'text' && result?.hits.length && !result.truncated ? (
        <div className="flex gap-1 px-2 pb-2">
          <Input
            className="h-8 min-w-0"
            value={replacement}
            onChange={(e) => setReplacement(e.target.value)}
            placeholder={t('codeMode.replace', 'Replace')}
          />
          <Button
            size="sm"
            variant="outline"
            disabled={busy}
            onClick={() => {
              setBusy(true)
              void replace([...new Set(result.hits.map((hit) => hit.path))], query, replacement)
                .catch(() =>
                  toast.error(
                    t('codeMode.replaceError', 'Check unsaved files and narrow the search.')
                  )
                )
                .finally(() => setBusy(false))
            }}
          >
            {t('codeMode.drafts', 'Replace in drafts')}
          </Button>
        </div>
      ) : null}
      {query && !result ? (
        <Loader2 className="m-3 size-4 animate-spin motion-reduce:animate-none" />
      ) : null}
      {result?.error ? (
        <p role="alert" className="p-3 text-xs text-destructive">
          {result.error}
        </p>
      ) : null}
      {result && !result.error ? (
        <div className="px-3 pb-1 text-xs text-muted-foreground">
          {result.hits.length
            ? t('codeMode.results', '{{total}} results', {
                total: result.hits.length + (result.truncated ? '+' : '')
              })
            : t('codeMode.noResults', 'No results')}
        </div>
      ) : null}
      <div className="scrollbar-sleek min-h-0 flex-1 overflow-auto">
        {result?.hits.map((hit, i) => (
          <Button
            key={i}
            id={`tcode-hit-${i}`}
            variant="ghost-inset"
            title={hit.path}
            className={`h-auto w-full justify-start gap-2 px-2 py-1.5 text-left ${
              i === index ? 'bg-accent' : ''
            }`}
            onClick={() => jump(hit)}
          >
            <FileTypeIcon filePath={hit.path} className="size-4 shrink-0" />
            <span className="flex min-w-0 flex-col">
              <span className="truncate">
                {hit.path.split('/').at(-1)}
                {hit.location ? ` · ${hit.location.line}` : ''}
              </span>
              <span className="truncate font-mono text-xs text-muted-foreground">
                {hit.preview || hit.path}
              </span>
            </span>
          </Button>
        ))}
      </div>
    </>
  )
}
