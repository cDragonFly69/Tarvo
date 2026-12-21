// @vitest-environment happy-dom

import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('./NativeChatPromptEditor', () => ({
  NativeChatPromptEditor: ({ placeholder }: { placeholder?: string }) => (
    <div data-testid="composer-placeholder">{placeholder}</div>
  )
}))
vi.mock('../pickers/NativeChatComposerMenus', () => ({ NativeChatComposerMenus: () => null }))
vi.mock('../controls/NativeChatComposerActions', () => ({ NativeChatComposerActions: () => null }))
vi.mock('../controls/NativeChatComposerMascot', () => ({ NativeChatComposerMascot: () => null }))
vi.mock('../controls/NativeChatComposerNotices', () => ({ NativeChatComposerNotices: () => null }))
vi.mock('../../attachments/chips/NativeChatImageAttachmentPreview', () => ({
  NativeChatImageAttachmentPreview: () => null
}))
vi.mock('../../drafts/use-native-chat-draft-unsaved', () => ({
  useNativeChatComposerDraftUnsaved: () => false
}))
vi.mock('../../native-chat-composer-glow', () => ({ useNativeChatComposerGlow: () => false }))

import { NativeChatComposerField } from './NativeChatComposerField'
import type { NativeChatComposerFieldProps } from '../../native-chat-composer-field-props'

const noop = (): void => {}

function fieldProps(overrides: Partial<NativeChatComposerFieldProps> = {}) {
  return {
    draftScopeKey: 'scope',
    textareaRef: { current: null },
    draft: '',
    disabled: false,
    hasPty: true,
    canSend: true,
    autocomplete: { mode: 'none' },
    mentionFiles: { files: [] },
    activeSuggestion: 0,
    notices: [],
    imageAttachments: [],
    sendButtonDisabled: false,
    isWorking: false,
    attachDisabled: false,
    dictationDisabled: false,
    isDictating: false,
    isDictationHoldMode: false,
    imeEnterGesture: {
      isComposing: () => false,
      ownsKeyDown: () => false
    },
    onDraftChange: noop,
    onTextareaSelect: noop,
    onKeyDown: noop,
    onImeSettled: noop,
    onPaste: noop,
    pickerListboxId: 'picker',
    onChoosePickerItem: noop,
    onRetrySkills: noop,
    onChooseMentionFile: noop,
    onRemoveImageAttachment: noop,
    onAttach: noop,
    onDictationToggle: noop,
    onDictationHoldStart: noop,
    onDictationHoldEnd: noop,
    onSend: noop,
    sessionOptionsSurface: null,
    sessionOptionsSnapshot: [],
    ...overrides
  } as unknown as NativeChatComposerFieldProps
}

afterEach(() => {
  cleanup()
})

describe('NativeChatComposerField gutter', () => {
  it('uses 4px bottom padding with the workspace footer and keeps 12px without it', () => {
    const { container, rerender } = render(
      <NativeChatComposerField {...fieldProps({ workspaceFooter: <div /> })} />
    )
    const gutter = container.querySelector<HTMLElement>('.native-chat-composer-gutter')!
    const card = gutter.querySelector('.native-chat-composer-card')
    expect(card?.classList.contains('rounded-2xl')).toBe(true)
    expect(card?.classList.contains('py-3')).toBe(true)
    expect(card?.classList.contains('focus-within:border-ring/40')).toBe(true)
    expect(gutter.classList.contains('pb-1')).toBe(true)
    expect(gutter.classList.contains('pb-1.5')).toBe(false)
    expect(gutter.classList.contains('pb-3')).toBe(false)

    rerender(<NativeChatComposerField {...fieldProps()} />)
    expect(gutter.classList.contains('pb-3')).toBe(true)
    expect(gutter.classList.contains('pb-1')).toBe(false)
  })

  it('shows the subsession steer hint as the empty-input placeholder', () => {
    render(<NativeChatComposerField {...fieldProps({ subsessionSteer: true })} />)
    expect(screen.getByTestId('composer-placeholder').textContent).toBe(
      'Send a message to steer this session'
    )
  })
})
