import { useEffect, useEffectEvent, useRef, useState } from 'react'
import type { AgentType } from '../../../../../../shared/agent-status/contracts/agent-status-types'
import {
  nativeChatShowsPixelCompanion,
  normalizeNativeChatPixelCompanionCount,
  type NativeChatPixelCompanionCount
} from '../../../../../../shared/native-chat/settings/native-chat-appearance-settings'
import { useAppStore } from '@/store/index'
import { installWindowVisibilityInterval } from '@/lib/window-activity/window-visibility-interval'
import * as dualMascotRigModule from '@/vendor/obsidian-prism/dual-mascot-rig.js'
import type { DualMascotStageHandle } from '@/vendor/obsidian-prism/dual-mascot-rig.js'

type DualMascotMountFn = typeof dualMascotRigModule.mountDualMascotStage

function resolveMountDualMascotStage(): DualMascotMountFn | undefined {
  if (typeof dualMascotRigModule.mountDualMascotStage === 'function') {
    return dualMascotRigModule.mountDualMascotStage
  }
  const globalRig = (
    globalThis as { __agDualMascotRig?: { mountDualMascotStage?: DualMascotMountFn } }
  ).__agDualMascotRig
  return typeof globalRig?.mountDualMascotStage === 'function'
    ? globalRig.mountDualMascotStage
    : undefined
}

const PET_COUNT_ORDER: readonly NativeChatPixelCompanionCount[] = [5, 2, 1]
const QUESTION_CARD_SELECTOR = '[data-native-chat-question-card]'
const QUEUE_ITEMS_SELECTOR = '[data-native-chat-queue][data-has-items]'

function resolveMascotSpec(count: NativeChatPixelCompanionCount): string {
  if (count === 1) {
    return 'r:c1'
  }
  if (count === 2) {
    return 'crab'
  }
  return 'minis'
}

function resolveMascotCamp(agent: AgentType | null | undefined): string {
  if (!agent) {
    return 'gemini'
  }
  const lower = agent.toLowerCase()
  if (lower === 'claude' || lower.startsWith('claude-')) {
    return 'claude'
  }
  if (lower === 'codex' || lower.includes('openai') || lower.includes('gpt')) {
    return 'openai'
  }
  if (lower.includes('deepseek')) {
    return 'deepseek'
  }
  return 'gemini'
}

function prefersReducedMotion(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  )
}

/**
 * Mounts Obsidian Prism's full dual-mascot pixel stage (Clawd, Cat, Dragon, Whale,
 * mini crabs, physics/drag/stacking, 11 habitat props, typing/question/stream reactions)
 * directly on the chat composer roof.
 */
export function NativeChatComposerMascot({
  agent,
  draft = '',
  isWorking = false,
  awaitingQuestion = false
}: {
  agent?: AgentType | null
  draft?: string
  isWorking?: boolean
  isListening?: boolean
  awaitingQuestion?: boolean
  onFocusComposer?: () => void
}): React.JSX.Element | null {
  const enabled = useAppStore((s) => nativeChatShowsPixelCompanion(s.settings))
  const petCount = useAppStore((s) =>
    normalizeNativeChatPixelCompanionCount(s.settings?.nativeChatPixelCompanionCount)
  )
  const stageRef = useRef<HTMLDivElement>(null)
  const rigRef = useRef<DualMascotStageHandle | null>(null)
  const prevWorkingRef = useRef(isWorking)
  const prevDraftRef = useRef(draft)

  const [domQuestionOpen, setDomQuestionOpen] = useState(false)
  const [domQueueOpen, setDomQueueOpen] = useState(false)

  const isQuestionActive = awaitingQuestion || domQuestionOpen
  const camp = resolveMascotCamp(agent)
  const mascotSpec = resolveMascotSpec(petCount)

  // Keep Obsidian Prism's theme attribute in sync with Tavro's light/dark root class.
  useEffect(() => {
    if (!enabled) {
      return
    }
    const root = document.documentElement
    const syncTheme = (): void => {
      root.setAttribute('data-ag-cs-theme', root.classList.contains('dark') ? 'dark' : 'light')
    }
    syncTheme()
    const observer = new MutationObserver(syncTheme)
    observer.observe(root, { attributes: true, attributeFilter: ['class'] })
    return () => observer.disconnect()
  }, [enabled])

  // Track question cards and queued message trays in the nearest chat dock so the mascot yields cleanly when queued messages sit above the composer.
  useEffect(() => {
    if (!enabled) {
      setDomQuestionOpen(false)
      setDomQueueOpen(false)
      return
    }
    const stage = stageRef.current
    const dock = stage?.closest('[data-native-chat-dock]')
    if (!dock) {
      setDomQuestionOpen(false)
      setDomQueueOpen(false)
      return
    }
    const sync = (): void => {
      setDomQueueOpen(dock.querySelector(QUEUE_ITEMS_SELECTOR) !== null)
      setDomQuestionOpen(
        awaitingQuestion ? false : dock.querySelector(QUESTION_CARD_SELECTOR) !== null
      )
    }
    sync()
    const observer = new MutationObserver(sync)
    observer.observe(dock, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['data-has-items']
    })
    return () => observer.disconnect()
  }, [enabled, awaitingQuestion])

  const mountCurrentStage = useEffectEvent((host: HTMLDivElement) => {
    const mountStage = resolveMountDualMascotStage()
    return mountStage?.(host, {
      installHeartbeat: (run, intervalMs) =>
        installWindowVisibilityInterval({ run, intervalMs, runOnVisible: () => {} }),
      camp,
      mascot: mascotSpec,
      streaming: isWorking,
      streamTier: 2,
      hasError: false,
      yieldMode: domQueueOpen ? 'peek' : 'none',
      miniPileEnabled: petCount === 5,
      quadEnabled: false,
      reducedMotion: prefersReducedMotion()
    })
  })

  // Mount and dispose the Obsidian Prism dual-mascot rig.
  useEffect(() => {
    const host = stageRef.current
    if (!enabled || !host) {
      rigRef.current?.dispose()
      rigRef.current = null
      return
    }

    const rig = mountCurrentStage(host)
    rigRef.current = rig ?? null

    return () => {
      rig?.dispose()
      rigRef.current = null
      host.textContent = ''
    }
  }, [enabled])

  // Push reactive state updates into the live rig.
  useEffect(() => {
    const rig = rigRef.current
    if (!rig) {
      return
    }
    rig.setState({
      camp,
      mascot: mascotSpec,
      streaming: isWorking,
      streamTier: 2,
      hasError: false,
      yieldMode: domQueueOpen ? 'peek' : 'none',
      miniPileEnabled: petCount === 5,
      quadEnabled: false,
      reducedMotion: prefersReducedMotion()
    })
  }, [camp, mascotSpec, petCount, isWorking, domQueueOpen])

  // Notify send when a turn begins.
  useEffect(() => {
    const wasWorking = prevWorkingRef.current
    prevWorkingRef.current = isWorking
    if (!wasWorking && isWorking) {
      rigRef.current?.notify?.('send', {})
    }
  }, [isWorking])

  // Drive quill writing, nodding, pause eye-scan, and ? / ! reactions while typing.
  useEffect(() => {
    if (draft === prevDraftRef.current) {
      return
    }
    prevDraftRef.current = draft
    if (draft.length > 0) {
      rigRef.current?.onUserType?.(draft)
    }
  }, [draft])

  // Tilt head with floating pixel ? while a question card awaits user input.
  useEffect(() => {
    if (!isQuestionActive) {
      return
    }
    const triggerQuestion = (): void => {
      rigRef.current?.onUserType?.('?')
    }
    triggerQuestion()
    return installWindowVisibilityInterval({ run: triggerQuestion, intervalMs: 2600 })
  }, [isQuestionActive])

  if (!enabled) {
    return null
  }

  return (
    <div
      ref={stageRef}
      data-composer-mascot=""
      data-yielded-for-queue={domQueueOpen ? '' : undefined}
      onContextMenu={(event) => {
        event.preventDefault()
        const nextCount =
          PET_COUNT_ORDER[(PET_COUNT_ORDER.indexOf(petCount) + 1) % PET_COUNT_ORDER.length]!
        void useAppStore.getState().updateSettings({ nativeChatPixelCompanionCount: nextCount })
      }}
      className="ag-cs-crab ag-cs-dual-stage"
    />
  )
}
