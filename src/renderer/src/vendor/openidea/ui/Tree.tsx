// OpenIDEA (Apache-2.0), modified for Tavro. See vendor/openidea/NOTICE.
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { VirtualizedList } from '@/components/ui/virtualized-list'
import { fuzzyMatch } from './match'
import { cn } from '@/lib/class-names'

interface Row<T> {
  node: T
  key: string
  depth: number
  parent: number
  parentKey: string | null
  expandable: boolean
  expanded: boolean
  loading?: boolean
  index: number
}

interface TreeProps<T> {
  roots: readonly T[]
  getKey: (node: T) => string
  getLabel: (node: T) => string
  getChildren: (node: T) => readonly T[] | undefined
  isExpandable: (node: T) => boolean
  expanded: ReadonlySet<string>
  onExpandedChange: (next: Set<string>) => void
  selected?: string
  onActivate: (node: T, preview: boolean) => void
  renderRow: (node: T, open: boolean, loading: boolean) => ReactNode
  label: string
  query: string
}

const ROW_HEIGHT = 36

export function Tree<T>(props: TreeProps<T>): React.JSX.Element {
  const { roots, getKey, isExpandable, getChildren, getLabel, expanded, query } = props
  const [lead, setLead] = useState<string | null>(null)
  const [scrollElement, setScrollElement] = useState<HTMLDivElement | null>(null)
  const scrollRef = useRef<HTMLDivElement | null>(null)
  const setScrollRef = useCallback((element: HTMLDivElement | null) => {
    scrollRef.current = element
    setScrollElement(element)
  }, [])
  const allRows = useMemo(() => {
    const result: Omit<Row<T>, 'index'>[] = []
    const walk = (nodes: readonly T[], depth: number, parent: number, parentKey: string | null) => {
      for (const node of nodes) {
        const key = getKey(node)
        const expandable = isExpandable(node)
        const isOpen = expandable && expanded.has(key)
        const index = result.length
        result.push({ node, key, depth, parent, parentKey, expandable, expanded: isOpen })
        if (isOpen) {
          const children = getChildren(node)
          if (children) walk(children, depth + 1, index, key)
          else
            result.push({
              node,
              key: `${key}\u0000loading`,
              depth: depth + 1,
              parent: index,
              parentKey: key,
              expandable: false,
              expanded: false,
              loading: true
            })
        }
      }
    }
    walk(roots, 0, -1, null)
    return result
  }, [roots, expanded, getKey, isExpandable, getChildren])

  const rows = useMemo(() => {
    if (!query) {
      return allRows.map((row, index) => ({ ...row, index }))
    }
    const matched = new Set<number>()
    allRows.forEach((row, i) => {
      if (row.loading || !fuzzyMatch(getLabel(row.node), query)) return
      for (let j = i; j >= 0 && !matched.has(j); j = allRows[j]!.parent) matched.add(j)
    })
    return allRows.filter((_, i) => matched.has(i)).map((row, index) => ({ ...row, index }))
  }, [allRows, query, getLabel])

  const indexOfLead = rows.findIndex((row) => row.key === (lead ?? props.selected))
  const index = Math.max(0, indexOfLead)
  const activeRow = rows[index]
  const activeKey = activeRow?.key

  useEffect(() => {
    if (!activeKey || !scrollRef.current) return
    const element = scrollRef.current.querySelector('[data-openidea-row="' + activeRow.index + '"]')
    element?.scrollIntoView({ block: 'nearest' })
  }, [activeKey, activeRow?.index])

  const setExpanded = (row: Row<T>, open: boolean) => {
    if (!row.expandable || row.expanded === open) return
    const next = new Set(expanded)
    if (open) next.add(row.key)
    else {
      next.delete(row.key)
      for (const key of next) if (key.startsWith(row.key + '/')) next.delete(key)
    }
    props.onExpandedChange(next)
  }
  const activate = (row: Row<T>, preview: boolean) => {
    if (row.loading) return
    setLead(row.key)
    if (row.expandable) setExpanded(row, !row.expanded)
    else props.onActivate(row.node, preview)
  }
  const renderRow = (row: Row<T>) => {
    const current = row.key === props.selected
    return (
      <div
        key={row.key}
        id={'openidea-row-' + row.index}
        data-openidea-row={row.index}
        role="treeitem"
        aria-level={row.depth + 1}
        aria-selected={current}
        aria-expanded={row.expandable ? row.expanded : undefined}
        data-current={current || undefined}
        title={row.key}
        className={cn(
          'flex w-full cursor-default items-center gap-1.5 rounded-md pr-2 text-sm select-none hover:bg-accent',
          current && 'bg-accent text-accent-foreground',
          row.key === lead && 'ring-1 ring-border ring-inset'
        )}
        style={{ height: ROW_HEIGHT, paddingLeft: 6 + row.depth * 16 }}
        onClick={(event) => {
          if (event.detail < 2 || !row.expandable) activate(row, event.detail < 2)
        }}
      >
        {props.renderRow(row.node, row.expanded, !!row.loading)}
      </div>
    )
  }
  return (
    <div
      role="tree"
      aria-label={props.label}
      tabIndex={0}
      ref={setScrollRef}
      className="scrollbar-sleek min-h-0 flex-1 overflow-auto outline-none focus-visible:ring-1 focus-visible:ring-ring focus-visible:ring-inset"
      aria-activedescendant={activeRow ? 'openidea-row-' + activeRow.index : undefined}
      onKeyDown={(event) => {
        if (!activeRow) return
        let target = index
        switch (event.key) {
          case 'ArrowDown':
            target++
            break
          case 'ArrowUp':
            target--
            break
          case 'Home':
            target = 0
            break
          case 'End':
            target = rows.length - 1
            break
          case 'ArrowLeft':
            if (activeRow.expanded) setExpanded(activeRow, false)
            else if (activeRow.parentKey)
              target = rows.findIndex((r) => r.key === activeRow.parentKey)
            break
          case 'ArrowRight':
            if (activeRow.expanded && rows[index + 1]?.parentKey === activeRow.key) target++
            else setExpanded(activeRow, true)
            break
          case 'Enter':
          case ' ':
            activate(activeRow, false)
            break
          default:
            return
        }
        event.preventDefault()
        if (rows[target]) setLead(rows[target].key)
      }}
    >
      <VirtualizedList
        rows={rows}
        getRowKey={(row) => row.key}
        renderRow={renderRow}
        scrollElement={scrollElement}
        estimateRowHeightPx={ROW_HEIGHT}
        activeRowKey={activeKey}
        minimumRows={50}
      />
    </div>
  )
}
