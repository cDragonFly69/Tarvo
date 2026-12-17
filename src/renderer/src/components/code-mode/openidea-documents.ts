import { replaceDrafts } from './replace-drafts'
import type { EditorState } from '@codemirror/state'
import { createStore } from 'zustand/vanilla'
import {
  activateTab,
  closeTab,
  cycleTab,
  openKeys,
  openTab,
  promoteTab,
  reopenClosed,
  togglePin,
  type Tab,
  type TabsState
} from '@/vendor/openidea/editor/core/model/tabs'
import type { WorkbenchChange } from '../../../../shared/code-workbench/workbench-protocol'
import {
  createDocument,
  fileFor,
  type Snapshot,
  type Document,
  type FileAccess,
  type Location
} from './openidea-document-state'
import { createFileHistory } from './code-navigation'

export type { Location } from './openidea-document-state'

export function createDocuments(files: FileAccess, tabs: TabsState) {
  const store = createStore<Snapshot>(() => ({
    tabs,
    canGoBack: false,
    canGoForward: false,
    dirty: new Set(),
    pending: new Set(),
    errors: new Map(),
    loading: false,
    current: undefined,
    location: undefined
  }))
  const documents = new Map<string, Document>()
  const reads = new Map<string, AbortController>()
  const stale = new Set<string>()
  let lifetime = new AbortController()

  function report(path: string, error?: unknown): void {
    const errors = new Map(store.getState().errors)
    if (error === undefined) {
      errors.delete(path)
    } else {
      errors.set(path, error instanceof Error ? error.message : String(error))
    }
    store.setState({ errors })
  }

  function updateDirty(path: string, document: Document): void {
    const { tabs, dirty, pending } = store.getState()
    const changed = pending.has(path) || !document.state.doc.eq(document.baseline)
    if (changed === dirty.has(path)) {
      return
    }
    const next = new Set(dirty)
    if (changed) {
      next.add(path)
    } else {
      next.delete(path)
    }
    const active = fileFor(tabs)
    store.setState({
      dirty: next,
      tabs:
        changed && active?.input.key === path && active.preview
          ? promoteTab(tabs, tabs.activePane, active.id)
          : tabs
    })
  }

  async function load(path: string, discard = false): Promise<void> {
    const original = documents.get(path)
    if (original?.saving || (!discard && store.getState().dirty.has(path))) {
      return
    }
    const before = original?.state.doc
    reads.get(path)?.abort()
    const request = new AbortController()
    reads.set(path, request)
    if (!original) {
      store.setState({ loading: true })
    }
    try {
      const disk = await files.read(path, request.signal)
      if (request.signal.aborted || original?.state.doc !== before || original?.saving) {
        return
      }
      if (original?.signature === disk.signature && !discard) {
        if (store.getState().errors.has(path)) {
          report(path)
        }
        return
      }
      const fresh = await createDocument(disk, path, request.signal)
      if (request.signal.aborted || original?.state.doc !== before || original?.saving) {
        return
      }
      if (original) {
        const anchor = Math.min(original.state.selection.main.head, fresh.state.doc.length)
        fresh.state = fresh.state.update({ selection: { anchor } }).state
        fresh.left = original.left
        fresh.top = original.top
      }
      documents.set(path, fresh)
      updateDirty(path, fresh)
      report(path)
      if (fileFor(store.getState().tabs)?.input.key === path) {
        store.setState({ current: fresh })
      }
    } catch (error) {
      if (!request.signal.aborted) {
        report(path, error)
      }
    } finally {
      if (reads.get(path) === request) {
        reads.delete(path)
        if (!original && fileFor(store.getState().tabs)?.input.key === path) {
          store.setState({ loading: false })
        }
      }
    }
  }

  const history = createFileHistory(fileFor(tabs)?.input.key)

  function select(next: TabsState, location?: Location): void {
    const open = openKeys(next)
    const path = fileFor(next)?.input.key
    const errors = new Map(store.getState().errors)
    for (const old of openKeys(store.getState().tabs)) {
      if (open.has(old)) {
        continue
      }
      documents.delete(old)
      reads.get(old)?.abort()
      reads.delete(old)
      errors.delete(old)
      stale.delete(old)
    }
    const current = path ? documents.get(path) : undefined
    store.setState({
      ...history.visit(path),
      tabs: next,
      errors,
      current,
      location,
      loading: !!path && !current
    })
    if (path && (!current || stale.has(path)) && !reads.has(path)) {
      stale.delete(path)
      void load(path)
    }
  }

  async function save(path: string): Promise<void> {
    const document = documents.get(path)
    if (!document || !store.getState().dirty.has(path)) {
      return
    }
    if (document.saving) {
      await document.saving
      return save(path)
    }
    reads.get(path)?.abort()
    const snapshot = document.state
    const signal = lifetime.signal
    store.setState({ pending: new Set(store.getState().pending).add(path) })
    const task = files
      .write({ path, signature: document.signature, content: snapshot.sliceDoc() }, signal)
      .then(({ signature }) => {
        document.baseline = snapshot.doc
        document.signature = signature
        report(path)
      })
      .catch((error: unknown) => {
        if (!signal.aborted) {
          report(path, error)
        }
        throw error
      })
      .finally(() => {
        document.saving = undefined
        const pending = new Set(store.getState().pending)
        pending.delete(path)
        store.setState({ pending })
        updateDirty(path, document)
      })
    document.saving = task
    await task
  }

  function refresh(changes?: WorkbenchChange[], secondary?: string): void {
    const active = fileFor(store.getState().tabs)?.input.key
    for (const path of openKeys(store.getState().tabs)) {
      if (
        changes &&
        !changes.some((change) => change.path === path || path.startsWith(`${change.path}/`))
      ) {
        continue
      }
      if (path === active || path === secondary) {
        void load(path)
      } else {
        stale.add(path)
      }
    }
  }

  return {
    store,
    save,
    refresh,
    model: (path: string) => documents.get(path),
    replace: (paths: string[], query: string, replacement: string) =>
      replaceDrafts(
        files,
        lifetime.signal,
        paths,
        query,
        replacement,
        (path) => store.getState().dirty.has(path) || store.getState().pending.has(path),
        (path, model) => {
          reads.get(path)?.abort()
          reads.delete(path)
          stale.delete(path)
          documents.set(path, model)
          const { tabs } = store.getState()
          select(openTab(tabs, tabs.activePane, { key: path }, { preview: false }).state)
          updateDirty(path, model)
        }
      ),
    navigate(direction: 'back' | 'forward') {
      const path = history.move(direction)
      const { tabs } = store.getState()
      if (!path) {
        return
      }
      select(openTab(tabs, tabs.activePane, { key: path }, { preview: true }).state)
    },
    start() {
      lifetime = new AbortController()
      select(store.getState().tabs)
      return () => {
        lifetime.abort()
        for (const request of reads.values()) {
          request.abort()
        }
        reads.clear()
      }
    },
    async saveAll() {
      for (const path of store.getState().dirty) {
        await save(path)
      }
    },
    edit(document: Document, state: EditorState) {
      const { path } = document
      if (documents.get(path) !== document) {
        return
      }
      const changed = document.state.doc !== state.doc
      document.state = state
      if (changed) {
        updateDirty(path, document)
      }
    },
    open(path: string, preview = false, location?: Location) {
      const { tabs } = store.getState()
      select(openTab(tabs, tabs.activePane, { key: path }, { preview }).state, location)
    },
    activate(id: string) {
      const { tabs } = store.getState()
      select(activateTab(tabs, tabs.activePane, id))
    },
    pin(id: string) {
      const { tabs } = store.getState()
      store.setState({ tabs: togglePin(tabs, tabs.activePane, id) })
    },
    close(tab: Tab, discard = false) {
      const { tabs, dirty, pending } = store.getState()
      const path = tab.input.key
      if (pending.has(path) || (!discard && dirty.has(path))) {
        return
      }
      const next = new Set(dirty)
      next.delete(path)
      store.setState({ dirty: next })
      select(closeTab(tabs, tabs.activePane, tab.id))
    },
    cycle(delta: number) {
      select(cycleTab(store.getState().tabs, delta))
    },
    reopen() {
      const restored = reopenClosed(store.getState().tabs)
      if (restored) {
        select(restored.state)
      }
    },
    reload: (path: string) => load(path, true)
  }
}

export type Documents = ReturnType<typeof createDocuments>
export type EditorDocument = NonNullable<Snapshot['current']>
