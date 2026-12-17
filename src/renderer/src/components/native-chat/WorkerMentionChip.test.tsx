// @vitest-environment happy-dom
import { cleanup, fireEvent, render } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import CommentMarkdown from '../comment-markdown/CommentMarkdown'
import {
  createNativeChatMentionExtension,
  withBoundBotMentions
} from './native-chat-markdown-mentions'
import { NativeChatLinkClickContext } from './links/actions/native-chat-link-click-context'
import { NativeChatToolFilePill } from './tools/lines/NativeChatToolFileTarget'
import { WorkerMentionChip } from './WorkerMentionChip'

afterEach(cleanup)

it('retains only valid worker destinations through Markdown and passes the exact href on click', () => {
  const open = vi.fn()
  const content =
    '[Worker: codex · gpt-6.3-astra (medium)](worker:ctx_a-b) [Worker: invalid](worker:ctx_a/b)'
  const names = withBoundBotMentions(null, content)
  const { container, getByRole } = render(
    <NativeChatLinkClickContext.Provider value={open}>
      <CommentMarkdown
        variant="document"
        content={content}
        extension={createNativeChatMentionExtension(names!, false)}
      />
    </NativeChatLinkClickContext.Provider>
  )
  const link = getByRole('link')
  expect(link.getAttribute('href')).toBe('worker:ctx_a-b')
  expect(link.className).toContain('no-underline')
  expect(link.className).toContain('inline-flex')
  expect(link.textContent).not.toContain('Worker:')
  expect(container.querySelectorAll('[data-worker-brand]')).toHaveLength(1)
  expect(link.querySelector('[data-worker-brand="openai"]')).not.toBeNull()
  fireEvent.click(link)
  expect(open).toHaveBeenCalledWith(expect.anything(), 'worker:ctx_a-b')
})

it.each([
  ['Claude', 'anthropic'],
  ['Antigravity', 'google'],
  ['DeepSeek', 'deepseek'],
  ['Grok', 'xai'],
  ['custom · gpt-6', 'openai'],
  ['custom', 'other']
])('matches the draft brand for %s', (name, brand) => {
  const { container } = render(<WorkerMentionChip name={name} id="ctx_test" selected={false} />)
  expect(container.querySelector('[data-worker-brand]')?.getAttribute('data-worker-brand')).toBe(
    brand
  )
})

it('keeps tool-row file targets muted, unboxed, and clickable', () => {
  const open = vi.fn()
  const { getByRole } = render(
    <NativeChatLinkClickContext.Provider value={open}>
      <NativeChatToolFilePill path="deploy.sh" label="deploy.sh:1-160" />
    </NativeChatLinkClickContext.Provider>
  )
  const link = getByRole('link')
  const shell = link.parentElement!
  expect(link.hasAttribute('data-native-chat-file-link')).toBe(true)
  expect(link.className).toContain('text-muted-foreground')
  expect(link.className).toContain('hover:text-foreground')
  expect(link.className).toContain('no-underline')
  expect(link.className).toContain('bg-transparent')
  expect(link.className).not.toContain('text-chat-file-link')
  expect(shell.className).toContain('text-muted-foreground')
  expect(shell.className).not.toMatch(/\bbg-(?!transparent\b)/)
  expect(shell.className).not.toContain('border')
  expect(shell.className).not.toContain('rounded-md')
  expect(shell.className).not.toContain('px-')
  expect(shell.querySelector('svg')?.getAttribute('stroke')).toBe('currentColor')
  fireEvent.click(link)
  expect(open).toHaveBeenCalledWith(
    expect.anything(),
    link.getAttribute('data-native-chat-link-href')
  )
})
