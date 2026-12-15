// @vitest-environment happy-dom

import { useRef } from 'react'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { TooltipProvider } from '@/components/ui/tooltip'
import { NativeChatQueuedMessageList } from './NativeChatQueuedMessageList'
import { NativeChatDock } from '../pane/dock/NativeChatDock'
import { NativeChatStructuredPromptCard } from '../prompts/NativeChatStructuredPromptCard'
import type { StructuredPromptItem } from '../../../../../shared/agent-session/view/structured-agent-session-message-projection'
import type { StructuredAgentSessionQueuedMessagesController } from './use-structured-agent-session-queued-messages'
import type { QueuedMessageCard } from '../../../../../shared/agent-session/view/structured-agent-session-queued-cards'
import { QUEUED_MESSAGE_PAUSED_SEND_FAILED } from '../../../../../shared/agent-session/requests/agent-session-queued-message-wire'

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

const card = (index: number, extra: Partial<QueuedMessageCard> = {}): QueuedMessageCard => ({
  messageId: `m${index}`,
  position: index,
  text: `Queued message ${index}`,
  state: 'waiting',
  hold: 'turn',
  ...extra
})

function controller(
  cards: QueuedMessageCard[],
  extra: Partial<StructuredAgentSessionQueuedMessagesController> = {}
): StructuredAgentSessionQueuedMessagesController {
  return {
    cards,
    queueCapable: true,
    holds: () => false,
    agentMail: [],
    agentMailEditable: () => false,
    mailLeads: false,
    stopping: false,
    clearCapable: true,
    pause: null,
    resume: vi.fn(async () => true),
    clear: vi.fn(async () => true),
    queuePending: null,
    pending: () => null,
    steer: vi.fn(async () => {}),
    remove: vi.fn(async () => {}),
    editCapable: true,
    editor: undefined,
    edit: vi.fn(async () => {}),
    steerHead: undefined,
    isWorking: false,
    ...extra
  }
}

function renderQueue(queue: StructuredAgentSessionQueuedMessagesController) {
  const pane = (value: StructuredAgentSessionQueuedMessagesController) => (
    <TooltipProvider>
      <div data-native-chat-root="true">
        <div data-native-chat-dock="">
          <NativeChatQueuedMessageList controller={value} chatWorktreeId={null} />
        </div>
      </div>
    </TooltipProvider>
  )
  const view = render(pane(queue))
  return (next: StructuredAgentSessionQueuedMessagesController) => view.rerender(pane(next))
}

const prompt: StructuredPromptItem = {
  itemId: 'queued-dock-question',
  revision: 0,
  sequence: 1,
  observedAt: 1,
  body: {
    kind: 'question',
    question: 'Which phase?',
    options: [],
    questions: [
      {
        id: 'phase',
        question: 'Which phase?',
        multiSelect: true,
        options: [{ id: 'draft', label: 'Draft' }]
      },
      {
        id: 'scope',
        question: 'Which scope?',
        multiSelect: true,
        options: [{ id: 'full', label: 'Full scope' }]
      }
    ],
    resolution: { state: 'pending', selectedOptionId: null, resolvedAt: null, resolvedBy: null }
  }
}

it('fits the live synchronous card, keeps all queued messages accessible, and submits only complete answers', async () => {
  const renderedBoxes = new Set([
    'data-native-chat-dock',
    'data-native-chat-queue',
    'data-native-chat-question-card',
    'data-native-chat-dock-clip',
    'data-native-chat-dock-pinned'
  ])
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (
    this: HTMLElement
  ) {
    return [...renderedBoxes].some((attribute) => this.hasAttribute(attribute))
      ? new DOMRect(0, 100, 380, 300)
      : new DOMRect()
  })
  vi.spyOn(HTMLElement.prototype, 'getClientRects').mockImplementation(function (
    this: HTMLElement
  ) {
    const rects = [...renderedBoxes].some((attribute) => this.hasAttribute(attribute))
      ? [this.getBoundingClientRect()]
      : []
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: fitting reads only the rect count.
    return rects as unknown as DOMRectList
  })
  const respond = vi.fn(async () => null)
  const queue = controller([1, 2, 3, 4, 5, 6].map((i) => card(i)))
  function Pane() {
    const answerInputRef = useRef<HTMLTextAreaElement>(null)
    return (
      <TooltipProvider>
        <div data-native-chat-root="">
          <NativeChatDock>
            <NativeChatQueuedMessageList controller={queue} chatWorktreeId={null} />
            <NativeChatStructuredPromptCard
              prompt={prompt}
              promptResponse={{ respond, holds: () => false }}
              onCancel={() => {}}
              shouldFocus={false}
              answerInputRef={answerInputRef}
            />
          </NativeChatDock>
        </div>
      </TooltipProvider>
    )
  }
  const view = render(<Pane />)
  expect(view.container.querySelector('[role="region"][data-native-chat-dock]')).toBeNull()
  expect(screen.getAllByRole('listitem')).toHaveLength(6)
  fireEvent.click(screen.getByRole('button', { name: 'Collapse' }))
  await act(async () => {})
  expect(screen.getAllByRole('listitem')).toHaveLength(6)
  fireEvent.click(screen.getByRole('button', { name: 'Expand' }))
  await act(async () => {})
  expect(screen.getAllByRole('listitem')).toHaveLength(6)

  fireEvent.click(screen.getByRole('button', { name: 'Next question' }))
  fireEvent.click(screen.getByRole('button', { name: /full scope/i }))
  fireEvent.click(screen.getByRole('button', { name: 'Next' }))
  expect(respond).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole('button', { name: /draft/i }))
  fireEvent.click(screen.getByRole('button', { name: 'Next' }))
  fireEvent.click(screen.getByRole('button', { name: 'Submit' }))
  expect(respond).toHaveBeenCalledWith(prompt, {
    kind: 'answers',
    answers: [
      { questionId: 'phase', optionIds: ['draft'] },
      { questionId: 'scope', optionIds: ['full'] }
    ]
  })
})

it('previews the current head while folded and resets the fold after the last message leaves', () => {
  const update = renderQueue(controller([card(7)]))
  expect(screen.getAllByRole('listitem')).toHaveLength(1)
  const fold = screen.getByRole('button', { name: /1 queued/i })
  fireEvent.click(fold)
  expect(screen.queryByRole('list')).toBeNull()
  expect(fold.textContent).toContain('Queued message 7')
  update(controller([card(9), card(4)]))
  expect(fold.getAttribute('aria-expanded')).toBe('false')
  expect(fold.textContent).toContain('Queued message 9')
  update(controller([]))
  expect(fold.isConnected).toBe(false)
  update(controller([card(12)]))
  expect(screen.getByRole('listitem').textContent).toContain('Queued message 12')
})

it('keeps every row actionable beyond the three visible rows and follows published order', () => {
  const queue = controller(
    [4, 7, 2, 5, 1].map((id) => card(id)),
    { isWorking: true }
  )
  const update = renderQueue(queue)
  const fold = screen.getByRole('button', { name: /5 queued/i })
  fireEvent.click(fold)
  expect(screen.queryByRole('list')).toBeNull()
  update({ ...queue, cards: [card(7), card(4), card(2), card(5), card(1)] })
  expect(fold.textContent).toContain('Queued message 7')
  fireEvent.click(fold)
  const rows = screen.getAllByRole('listitem')
  expect(rows).toHaveLength(5)
  fireEvent.click(within(rows[0]!).getByRole('button', { name: 'Steer' }))
  fireEvent.click(within(rows[4]!).getByRole('button', { name: 'Delete' }))
  fireEvent.click(within(rows[1]!).getByRole('button', { name: 'Edit message' }))
  expect(queue.steer).toHaveBeenCalledWith('m7')
  expect(queue.remove).toHaveBeenCalledWith('m1')
  expect(queue.edit).toHaveBeenCalledWith('m4')
})

it('keeps the drag handle’s arrows and the last row’s send bound to the displayed order', () => {
  const move = vi.fn(async () => {})
  const queue = controller(
    [5, 7, 2, 4].map((id) => card(id)),
    {
      reorder: { scope: 'test', pending: false, move }
    }
  )
  renderQueue(queue)
  const last = within(screen.getAllByRole('listitem')[3]!)
  fireEvent.keyDown(last.getByRole('button', { name: 'Reorder message' }), { key: 'ArrowUp' })
  expect(move).toHaveBeenCalledWith('m4', { beforeMessageId: 'm2' })
  fireEvent.click(last.getByRole('button', { name: 'Send' }))
  expect(queue.steer).toHaveBeenCalledWith('m4')
})

it('only clears when the visible queue can be cleared', () => {
  const queue = controller([card(1), card(2)])
  const update = renderQueue({ ...queue, clearCapable: false })
  expect(screen.queryByRole('button', { name: 'Clear all' })).toBeNull()
  update(queue)
  fireEvent.click(screen.getByRole('button', { name: 'Clear all' }))
  expect(queue.clear).toHaveBeenCalledTimes(1)
})

it("shows a send-failed card as Couldn't send with Retry, which sends it again", () => {
  const queue = controller([
    card(1),
    card(2, { hold: 'paused', pausedReason: QUEUED_MESSAGE_PAUSED_SEND_FAILED })
  ])
  renderQueue(queue)
  fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
  expect(queue.steer).toHaveBeenCalledWith('m2')
  // The healthy card keeps its Send.
  expect(screen.getAllByRole('button', { name: 'Send' })).toHaveLength(1)
})

it('lifts the three-row limit only while a queued message is being edited', () => {
  const queue = controller([card(1), card(2), card(3), card(4)])
  const update = renderQueue(queue)
  const list = screen.getByRole('list')
  const threeRows = 'max-h-[calc(var(--queued-row-height)*3)]'
  expect(list.classList.contains(threeRows)).toBe(true)
  update({
    ...queue,
    editor: {
      messageId: 'm2',
      draftScopeKey: 'queue-edit',
      text: 'Draft',
      change: vi.fn(),
      acquiring: false,
      saving: false,
      canSave: true,
      imagesCapable: false,
      save: vi.fn(),
      cancel: vi.fn()
    }
  })
  expect(list.classList.contains('max-h-72')).toBe(true)
  expect(list.classList.contains(threeRows)).toBe(false)
  update(queue)
  expect(list.classList.contains(threeRows)).toBe(true)
  expect(list.classList.contains('max-h-72')).toBe(false)
})

it('keeps the full-message anchor visible while its portal owns the queue, then releases it', async () => {
  const update = renderQueue(
    controller([
      card(1),
      card(2, { hold: 'paused', pausedReason: QUEUED_MESSAGE_PAUSED_SEND_FAILED })
    ])
  )
  const root = document.querySelector('[data-native-chat-root]')!
  const fold = screen.getByRole('button', { name: /2 queued/i })
  const trigger = screen.getByRole('button', { name: 'Show full message' })
  act(() => trigger.focus())
  await act(async () => root.setAttribute('data-native-chat-dock-fit', 'queue'))
  fireEvent.click(trigger)
  const dialog = await screen.findByRole('dialog')
  act(() => dialog.blur())
  expect(fold.getAttribute('aria-expanded')).toBe('true')
  expect(root.querySelector('[data-list-focus]')).not.toBeNull()
  await act(async () => root.removeAttribute('data-native-chat-dock-fit'))
  fireEvent.keyDown(document, { key: 'Escape' })
  await waitFor(() => expect(document.activeElement).toBe(trigger))
  fireEvent.click(trigger)
  await screen.findByRole('dialog')
  await act(async () => root.setAttribute('data-native-chat-dock-fit', 'queue'))
  update(controller([card(1)]))
  await waitFor(() => expect(fold.getAttribute('aria-expanded')).toBe('false'))
})

it('returns focus to the visible queue header when a short dock folds after preview dismissal', async () => {
  renderQueue(
    controller([card(1, { hold: 'paused', pausedReason: QUEUED_MESSAGE_PAUSED_SEND_FAILED })])
  )
  const root = document.querySelector('[data-native-chat-root]')!
  const fold = screen.getByRole('button', { name: /1 queued/i })
  const trigger = screen.getByRole('button', { name: 'Show full message' })
  act(() => trigger.focus())
  fireEvent.click(trigger)
  await screen.findByRole('dialog')
  await act(async () => root.setAttribute('data-native-chat-dock-fit', 'queue composer'))
  fireEvent.keyDown(document, { key: 'Escape' })
  await waitFor(() => expect(document.activeElement).toBe(fold))
  expect(fold.getAttribute('aria-expanded')).toBe('false')
})

it('keeps a list folded for room folded while only its header has focus, and says so', async () => {
  renderQueue(controller([card(1), card(2)]))
  const root = document.querySelector('[data-native-chat-root]')!
  // The fit pass sets this attribute in the app; the toggle mirrors it through a mutation observer.
  await act(async () => root.setAttribute('data-native-chat-dock-fit', 'queue'))
  const fold = screen.getByRole('button', { name: /^(Queued|[0-9]+ queued)/i })
  expect(fold.getAttribute('aria-expanded')).toBe('false')
  act(() => fold.focus())
  expect(fold.getAttribute('aria-expanded')).toBe('false')
  expect(root.querySelector('[data-list-focus]')).toBeNull()
  // A row that holds focus keeps the list open, and the toggle reports it.
  act(() => screen.getAllByRole('button', { name: 'Send' })[0]!.focus())
  expect(fold.getAttribute('aria-expanded')).toBe('true')
  act(() => fold.focus())
  expect(fold.getAttribute('aria-expanded')).toBe('false')
})

it('keeps an unconfirmed delivery’s Send instead of calling it a failure', () => {
  renderQueue(
    controller([
      card(1, { state: 'returned', hold: 'returned', returnedRejection: { kind: 'unconfirmed' } })
    ])
  )
  expect(screen.queryByText("Couldn't send")).toBeNull()
  expect(screen.queryByRole('button', { name: 'Retry' })).toBeNull()
  expect(screen.getByRole('button', { name: 'Send' })).toBeTruthy()
})

it('opens a list the person had folded in one activation once the dock folds it too', async () => {
  renderQueue(controller([card(1), card(2)]))
  const fold = screen.getByRole('button', { name: /^(Queued|[0-9]+ queued)/i })
  fireEvent.click(fold)
  expect(document.querySelector('ul')!.hidden).toBe(true)
  const root = document.querySelector('[data-native-chat-root]')!
  await act(async () => root.setAttribute('data-native-chat-dock-fit', 'queue'))
  fireEvent.click(fold)
  expect(document.querySelector('ul')!.hidden).toBe(false)
  expect(fold.getAttribute('aria-expanded')).toBe('true')
})

it('names a later send failure in a folded header when an unconfirmed card comes first', () => {
  renderQueue(
    controller([
      card(1, { state: 'returned', hold: 'returned', returnedRejection: { kind: 'unconfirmed' } }),
      card(2, { hold: 'paused', pausedReason: QUEUED_MESSAGE_PAUSED_SEND_FAILED })
    ])
  )
  fireEvent.click(screen.getByRole('button', { name: /^(Queued|[0-9]+ queued)/i }))
  expect(screen.getByRole('button', { name: /2 queued.*couldn't send/i })).toBeTruthy()
})

// The row's targets sit flush, so none may shrink under 24px: not the chevron, and not any of them at the
// smallest text size, where the chat's spacing unit makes a size-6 button about 20.6px (CSS the test DOM does not run).
it('keeps every control in a queued row a 24px target', () => {
  vi.spyOn(HTMLElement.prototype, 'scrollWidth', 'get').mockReturnValue(400)
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(100)
  renderQueue(
    controller(
      [
        card(1, {
          hold: 'paused',
          pausedReason: QUEUED_MESSAGE_PAUSED_SEND_FAILED,
          images: [{ type: 'image-ref', path: '/tmp/mock.png', alt: 'Mock' }]
        }),
        card(2)
      ],
      { isWorking: true }
    )
  )
  for (const row of screen.getAllByRole('listitem')) {
    const targets = [
      ...within(row).getAllByRole('button'),
      ...within(row).queryAllByRole('img', { name: /image/i })
    ]
    expect(
      targets.map((target) => target.getAttribute('aria-label') ?? target.textContent)
    ).toEqual(expect.arrayContaining(['Show full message', 'Delete']))
    for (const target of targets) {
      expect(target.classList.contains('min-w-[24px]')).toBe(true)
      expect(target.classList.contains('min-h-[24px]')).toBe(true)
      expect([...target.classList].some((name) => /^w-\d/.test(name))).toBe(false)
    }
  }
})
