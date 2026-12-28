// @vitest-environment happy-dom
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { TooltipProvider } from '@/components/ui/tooltip'
import { NativeChatJumpToLatest } from '../viewport/scroll/NativeChatJumpToLatest'
import { cleanup, fireEvent, render } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { NativeChatLinkClickContext } from '../links/actions/native-chat-link-click-context'
import { NativeChatAgentContext } from '../native-chat-agent-context'
import { NativeChatToolFilePill } from '../tools/lines/NativeChatToolFileTarget'
import { NativeChatMarkdown } from './NativeChatMarkdown'

afterEach(cleanup)

it('keeps test files distinct from regular TS in transparent teal links', () => {
  const { container } = render(
    <NativeChatMarkdown
      variant="document"
      content="[a.ts](/a.ts) [a.test.ts](/a.test.ts) [a.spec.ts](/a.spec.ts)"
    />
  )
  const icons = [...container.querySelectorAll('[data-file-language="typescript"]')]
  expect(icons.map((icon) => icon.className.includes('--file-lang-yaml'))).toEqual([
    false,
    true,
    true
  ])
  const theme = readFileSync(join(import.meta.dirname, '../../../assets/main.css'), 'utf8')
  expect(theme).toContain('--chat-file-link: #0e6f7a;')
  expect(theme).toContain('--chat-file-link: #5eead4;')
  const css = readFileSync(join(import.meta.dirname, 'native-chat-markdown.css'), 'utf8')
  expect(css).toMatch(
    /a\[data-native-chat-file-link\] \{[^}]*border: 0;[^}]*background: transparent;[^}]*color: var\(--chat-file-link\)/
  )
})

it('keeps the glass jump control above the worker dock and fades only as the viewport scrolls', () => {
  const { getByRole } = render(
    <TooltipProvider>
      <NativeChatJumpToLatest visible onJump={() => {}} label="滚动到底部" />
    </TooltipProvider>
  )
  const jump = getByRole('button')
  expect(jump.getAttribute('aria-label')).toBe('滚动到底部')
  expect(jump.textContent).toBe('')
  expect(jump.className).toContain('rounded-full')
  expect(jump.className).toContain('backdrop-blur-md')
  expect(jump.className).toContain('--native-chat-worker-jump-lift')
  const css = readFileSync(
    join(import.meta.dirname, '../appearance/native-chat-appearance.css'),
    'utf8'
  )
  expect(css).toMatch(
    /\[data-native-chat-scroll\] \{[^}]*mask-image:[^}]*animation-timeline: scroll\(self\)/
  )
})

it('marks workspace file links, including inline code, while leaving web links plain', () => {
  const open = vi.fn()
  const { container } = render(
    <NativeChatLinkClickContext.Provider value={open}>
      <NativeChatMarkdown
        variant="document"
        content="[CodeModeHost.tsx](file:///repo/CodeModeHost.tsx#L42) [TitlebarLeftControls.tsx](/repo/TitlebarLeftControls.tsx) [`main.css`](src/main.css) [docs](https://example.org/main.css)"
      />
    </NativeChatLinkClickContext.Provider>
  )
  const anchors = [...container.querySelectorAll('a')]
  expect(anchors).toHaveLength(4)
  expect(
    anchors.slice(0, 3).every((anchor) => anchor.hasAttribute('data-native-chat-file-link'))
  ).toBe(true)
  expect(anchors[3].hasAttribute('data-native-chat-file-link')).toBe(false)
  expect(container.querySelectorAll('[data-native-chat-file-chip]')).toHaveLength(3)
  expect(anchors[2].querySelector('code')?.textContent).toBe('main.css')
  fireEvent.click(anchors[0])
  expect(open).toHaveBeenCalledWith(
    expect.anything(),
    expect.stringContaining('#tavro-native-chat-file=')
  )
})

it('shares document links across agents', () => {
  const { container } = render(
    <NativeChatAgentContext.Provider value="antigravity">
      <NativeChatMarkdown
        variant="document"
        content="[CodeModeHost.tsx](/repo/CodeModeHost.tsx) and [`main.css`](file:///repo/main.css)"
      />
    </NativeChatAgentContext.Provider>
  )
  const anchors = [...container.querySelectorAll('a')]
  expect(anchors).toHaveLength(2)
  expect(anchors.every((anchor) => anchor.hasAttribute('data-native-chat-file-link'))).toBe(true)
  expect(container.querySelectorAll('[data-native-chat-file-chip]')).toHaveLength(2)
  expect(container.querySelector('[data-file-language="react"]')).not.toBeNull()
})

it('keeps muted tool file targets distinct from teal markdown links', () => {
  const open = vi.fn()
  const { container } = render(
    <NativeChatLinkClickContext.Provider value={open}>
      <NativeChatToolFilePill path="/repo/deploy.sh" label="deploy.sh" />
      <NativeChatMarkdown variant="document" content="[spec.md](/repo/spec.md)" />
    </NativeChatLinkClickContext.Provider>
  )
  const markdownLink = container.querySelector('a[data-native-chat-file-link]')
  expect(markdownLink).not.toBeNull()
  expect(markdownLink?.className).not.toContain('text-muted-foreground')
  const toolLink = container.querySelector('[role="link"][data-native-chat-file-link]')
  expect(toolLink?.className).toContain('text-muted-foreground')
  expect(toolLink?.className).not.toContain('text-chat-foreground')
})
