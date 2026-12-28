// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { useState } from 'react'
import { afterEach, expect, it, vi } from 'vitest'
import { directoryNode, fileNode } from '../tree/file-explorer-tree-node-test-fixtures'
import { ExplorerFileIcon } from './ExplorerFileIcon'
import { FileExplorerQueryStrip } from './FileExplorerQueryStrip'
import { FileExplorerRow, type FileExplorerRowProps } from './FileExplorerRow'

afterEach(cleanup)

it.each([
  ['src/index.ts', 'typescript'],
  ['app.JS', 'javascript'],
  ['package.json', 'json'],
  ['notes.md', 'markdown'],
  ['run.sh', 'shell'],
  ['build.yaml', 'yaml'],
  ['cargo.toml', 'toml'],
  ['index.html', 'html'],
  ['main.css', 'css']
])('renders the language glyph for %s', (filePath, language) => {
  const { container } = render(<ExplorerFileIcon filePath={filePath} />)
  expect(container.querySelector('[data-file-language]')?.getAttribute('data-file-language')).toBe(
    language
  )
})

it.each([
  ['README.md', 'book-open'],
  ['AGENTS.md', 'bot'],
  ['CLAUDE.md', 'sparkle'],
  ['pnpm-lock.yaml', 'lock-keyhole'],
  ['logo.svg', 'pen-tool'],
  ['logo.png', 'image'],
  ['.oxlintrc', 'settings-2'],
  ['.nvmrc', 'settings-2']
])('distinguishes %s in the tree', (filePath, glyph) => {
  const { container } = render(<ExplorerFileIcon filePath={filePath} />)
  expect(container.querySelector(`.lucide-${glyph}`)).not.toBeNull()
})

function QueryStrip(): React.JSX.Element {
  const [view, setView] = useState<'files' | 'search'>('files')
  return (
    <FileExplorerQueryStrip view={view} onSelectView={setView}>
      <input hidden={view !== 'files'} data-explorer-query-input="files" />
      <input hidden={view !== 'search'} data-explorer-query-input="search" />
    </FileExplorerQueryStrip>
  )
}

it('keeps the focused query and its value when switching modes twice', () => {
  render(<QueryStrip />)
  const names = screen.getByRole('textbox')
  names.focus()
  fireEvent.change(names, { target: { value: 'index' } })
  fireEvent.click(screen.getByRole('radio', { name: 'Search file contents' }))
  expect(document.activeElement?.getAttribute('data-explorer-query-input')).toBe('search')
  fireEvent.click(screen.getByRole('radio', { name: 'Filter files by name' }))
  expect(document.activeElement).toBe(names)
  expect(names).toHaveProperty('value', 'index')
})

const idle = vi.fn()
const rowProps = {
  isExpanded: false,
  isLoading: false,
  isSelected: false,
  isFlashing: false,
  selectedPaths: new Set<string>(),
  nodeStatus: 'modified',
  statusColor: 'var(--git-decoration-modified)',
  isIgnored: false,
  deleteShortcutLabel: 'Delete',
  canOpenInTavroBrowser: false,
  canCollapseFolderSubtree: true,
  targetDir: directoryNode.path,
  targetDepth: 1,
  selectionSize: 1,
  canAddAsProject: false,
  onDoubleClick: idle,
  onViewFile: idle,
  onContextMenuSelect: idle,
  onCopyPaths: idle,
  onStartNew: idle,
  onStartRename: idle,
  onDuplicate: idle,
  onAddFolderAsProject: idle,
  onOpenInTerminal: idle,
  onRequestDelete: idle,
  onCollapseFolderSubtree: idle,
  onFindInFolder: idle,
  onMoveDrop: idle,
  onDragTargetChange: idle,
  onDragSourceChange: idle,
  onDragExpandDir: idle,
  onNativeDragTargetChange: idle,
  onNativeDragExpandDir: idle
} satisfies Omit<FileExplorerRowProps, 'node' | 'onClick'>

function Tree(): React.JSX.Element {
  const [expanded, setExpanded] = useState(false)
  const [selected, setSelected] = useState(false)
  return (
    <>
      <FileExplorerRow
        {...rowProps}
        node={directoryNode}
        isExpanded={expanded}
        onClick={() => setExpanded(!expanded)}
      />
      {expanded && (
        <FileExplorerRow
          {...rowProps}
          node={fileNode}
          isSelected={selected}
          onClick={() => setSelected(true)}
        />
      )}
    </>
  )
}

it('expands a folder, selects a draggable modified file, and collapses again', () => {
  render(<Tree />)
  const folder = screen.getByRole('button', { name: /src/ })
  fireEvent.click(folder)
  expect(folder.getAttribute('aria-expanded')).toBe('true')
  const file = screen.getByRole('button', { name: /index.ts M/ })
  fireEvent.click(file)
  expect(file.getAttribute('data-selected')).toBe('true')
  expect(file.getAttribute('draggable')).toBe('true')
  const dataTransfer = new DataTransfer()
  fireEvent.dragStart(file, { dataTransfer })
  expect(dataTransfer.getData('text/x-tavro-file-path')).toBe('/repo/src/index.ts')
  fireEvent.click(folder)
  expect(screen.queryByText('index.ts')).toBeNull()
})
