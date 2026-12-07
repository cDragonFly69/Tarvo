import type { Editor } from '@tiptap/react'
import { useEffect, useRef } from 'react'
import * as smoothCaretModule from '@/vendor/obsidian-prism/smooth-caret.js'
import { mountedEditorView } from './native-chat-mounted-editor-view'

type CreateSmoothCaretFn = typeof smoothCaretModule.createSmoothCaretController

function resolveCreateSmoothCaretController(): CreateSmoothCaretFn | undefined {
  if (typeof smoothCaretModule.createSmoothCaretController === 'function') {
    return smoothCaretModule.createSmoothCaretController
  }
  const globalApi = (
    globalThis as { __agPrismSmoothCaret?: { createSmoothCaretController?: CreateSmoothCaretFn } }
  ).__agPrismSmoothCaret
  return typeof globalApi?.createSmoothCaretController === 'function'
    ? globalApi.createSmoothCaretController
    : undefined
}

function prefersReducedMotion(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  )
}

function setAttrIfChanged(el: Element, key: string, value: string): void {
  if (el.getAttribute(key) !== value) {
    el.setAttribute(key, value)
  }
}

/**
 * Wires Obsidian Prism's FastDOM smooth typing caret engine (`smooth-caret.js`)
 * to Tavro's TipTap/ProseMirror prompt editor with IME composition safety.
 */
export function useNativeChatSmoothCaret({
  editor,
  disabled
}: {
  editor: Editor | null
  disabled?: boolean
}): void {
  const composingRef = useRef(false)

  useEffect(() => {
    if (!editor || disabled || prefersReducedMotion()) {
      return
    }
    const view = mountedEditorView(editor)
    if (!view) {
      return
    }

    const createController = resolveCreateSmoothCaretController()
    if (!createController) {
      return
    }
    let destroyed = false
    const ctl = createController({
      isDestroyed: () => destroyed,
      isEnabled: () => !destroyed && !disabled && !composingRef.current && !prefersReducedMotion(),
      setAttrIfChanged,
      runGuardedMut: (fn) => fn()
    })

    const handleUpdate = (): void => {
      ctl.invalidateSelection()
      ctl.queue(true, false, false, false)
    }
    const handleSelection = (): void => {
      ctl.invalidateSelection()
      ctl.queue(false, false, false, false)
    }
    const handleFocus = (): void => {
      ctl.invalidateLayout()
      ctl.queue(false, true, true, false)
    }
    const handleBlur = (): void => {
      ctl.queue(false, true, false, false)
    }
    const handleScroll = (): void => {
      ctl.queue(false, false, false, true)
    }
    const handleCompositionStart = (): void => {
      composingRef.current = true
      ctl.teardown()
    }
    const handleCompositionEnd = (): void => {
      composingRef.current = false
      ctl.invalidateLayout()
      ctl.queue(true, false, true, false)
    }

    editor.on('update', handleUpdate)
    editor.on('selectionUpdate', handleSelection)
    editor.on('focus', handleFocus)
    editor.on('blur', handleBlur)

    const dom = view.dom
    dom.addEventListener('scroll', handleScroll, { passive: true })
    dom.addEventListener('compositionstart', handleCompositionStart)
    dom.addEventListener('compositionend', handleCompositionEnd)
    window.addEventListener('blur', handleBlur)
    window.addEventListener('focus', handleFocus)

    ctl.queue(false, false, true, false)

    return () => {
      destroyed = true
      editor.off('update', handleUpdate)
      editor.off('selectionUpdate', handleSelection)
      editor.off('focus', handleFocus)
      editor.off('blur', handleBlur)
      dom.removeEventListener('scroll', handleScroll)
      dom.removeEventListener('compositionstart', handleCompositionStart)
      dom.removeEventListener('compositionend', handleCompositionEnd)
      window.removeEventListener('blur', handleBlur)
      window.removeEventListener('focus', handleFocus)
      ctl.teardown()
    }
  }, [editor, disabled])
}
