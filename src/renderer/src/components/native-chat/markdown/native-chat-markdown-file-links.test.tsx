// @vitest-environment happy-dom
import { cleanup, fireEvent, render } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { NativeChatLinkClickContext } from '../links/actions/native-chat-link-click-context'
import { NativeChatAgentContext } from '../native-chat-agent-context'
import { NativeChatToolFilePill } from '../tools/lines/NativeChatToolFileTarget'
import { NativeChatMarkdown } from './NativeChatMarkdown'

afterEach(cleanup)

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

it('keeps antigravity file pills marked as file links without underline', () => {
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
  expect(container.querySelectorAll('[data-antigravity-file-pill]')).toHaveLength(2)
})

it('keeps muted tool file targets distinct from deep-blue markdown links', () => {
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
