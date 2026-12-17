import { bindCodeNavigation, useCodeNavigation } from './code-navigation'
import { describe, expect, it } from 'vitest'
import { initialTabsState } from '@/vendor/openidea/editor/core/model/tabs'
import { createDocuments, type Documents } from './openidea-documents'

const path = 'src/示例 file.txt'

function loaded(documents: Documents): Promise<void> {
  return new Promise((resolve) => {
    const stop = documents.store.subscribe((state) => {
      if (!state.loading) {
        stop()
        resolve()
      }
    })
    documents.open(path, true)
  })
}

function insert(documents: Documents, text: string): void {
  const doc = documents.store.getState().current!
  documents.edit(doc, doc.state.update({ changes: { from: 0, insert: text } }).state)
}

describe('OpenIDEA document ownership', () => {
  it('replays replaced previews, preserves edits and truncates forward visits on a new branch', async () => {
    const docs = createDocuments(
      {
        read: async () => ({ content: '', signature: 'a' }),
        write: async () => ({ signature: 'b' })
      },
      initialTabsState()
    )
    const state = docs.store.getState
    await loaded(docs)
    insert(docs, 'draft')
    docs.open('b.txt', true)
    docs.open('c.txt', true)
    docs.navigate('back')
    expect(state().tabs.panes[state().tabs.activePane].tabs.map((tab) => tab.input.key)).toEqual([
      path,
      'b.txt'
    ])
    docs.navigate('back')
    expect(state().current?.state.doc.toString()).toBe('draft')
    expect(state().canGoBack).toBe(false)
    docs.navigate('forward')
    expect(state().canGoForward).toBe(true)
    docs.open('d.txt')
    expect(state().canGoForward).toBe(false)
    docs.navigate('back')
    const { tabs } = state()
    const pane = tabs.panes[tabs.activePane]
    expect(pane.tabs.find((tab) => tab.id === pane.active)?.input.key).toBe('b.txt')
  })

  it('keeps later edits dirty and saves against the accepted CRLF snapshot', async () => {
    const first = Promise.withResolvers<{ signature: string }>()
    const writes: { content: string; signature: string }[] = []
    const docs = createDocuments(
      {
        read: async () => ({ content: 'line\r\n', signature: 'a' }),
        write: async ({ content, signature }) => {
          writes.push({ content, signature })
          return writes.length === 1 ? first.promise : { signature: 'c' }
        }
      },
      initialTabsState()
    )
    await loaded(docs)
    insert(docs, 'A')
    const saving = docs.save(path)
    insert(docs, 'B')
    first.resolve({ signature: 'b' })
    await saving
    expect([...docs.store.getState().dirty]).toEqual([path])
    docs.open('elsewhere.txt', true)
    const { tabs } = docs.store.getState()
    expect(tabs.panes[tabs.activePane].tabs.map((tab) => tab.input.key)).toEqual([
      path,
      'elsewhere.txt'
    ])
    await docs.saveAll()
    expect(writes).toEqual([
      { content: 'Aline\r\n', signature: 'a' },
      { content: 'BAline\r\n', signature: 'b' }
    ])
    expect(docs.store.getState().dirty.size).toBe(0)
  })

  it('retains an edit made during an outstanding disk refresh and a rejected save', async () => {
    const changed = Promise.withResolvers<{ signature: string; content: string }>()
    let first = true
    const docs = createDocuments(
      {
        read: async () => {
          if (first) {
            first = false
            return { content: 'base', signature: 'a' }
          }
          return changed.promise
        },
        write: async () => {
          throw new Error('disk conflict')
        }
      },
      initialTabsState()
    )
    await loaded(docs)
    const refreshing = docs.reload(path)
    insert(docs, 'draft ')
    changed.resolve({ content: 'external', signature: 'b' })
    await refreshing
    await expect(docs.save(path)).rejects.toThrow('disk conflict')
    const { current, dirty, errors } = docs.store.getState()
    expect(current?.state.sliceDoc()).toBe('draft base')
    expect([...dirty]).toEqual([path])
    expect(errors.get(path)).toBe('disk conflict')
  })
})

it('keeps split drafts under the same save and header navigation guards', async () => {
  const docs = createDocuments(
    {
      read: async () => ({ content: 'one', signature: 'disk' }),
      write: async () => ({ signature: 'written' })
    },
    initialTabsState()
  )
  const release = bindCodeNavigation(docs)
  try {
    await docs.replace(['a.txt', 'b.txt'], 'one', 'two')
    const secondary = docs.model('a.txt')!
    docs.edit(secondary, secondary.state.update({ changes: { from: 3, insert: '!' } }).state)
    expect(docs.store.getState().dirty.size).toBe(2)
    await expect(docs.replace(['a.txt'], 'one', 'three')).rejects.toThrow()
    const nav = useCodeNavigation.getState
    expect(nav()?.canGoBack).toBe(true)
    nav()?.navigate('back')
    expect(docs.store.getState().current?.state.sliceDoc()).toBe('two!')
    expect(nav()?.canGoForward).toBe(true)
    nav()?.navigate('forward')
    expect(docs.store.getState().current?.state.sliceDoc()).toBe('two')
  } finally {
    release()
  }
})
