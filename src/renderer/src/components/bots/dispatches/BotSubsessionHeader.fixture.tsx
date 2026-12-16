import { useState } from 'react'
import {
  MessageSquarePlus,
  ScanLine,
  Settings,
  SquareSplitVertical,
  SquareTerminal
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { defineFixture } from '../../../component-fixtures/component-fixture'
import { setRendererUiLanguage } from '@/i18n/i18n'
import type { Bot } from '../../../../../shared/bot-types'
import type { WorkerAutoCloseState } from '../../../../../shared/orchestration/workers/worker-auto-close'
import { BotSubsessionUnifiedHeaderView } from './BotSubsessionUnifiedHeader'

const BOT: Bot = {
  id: 'bot-rust',
  name: 'Rust 迁移',
  hostId: 'local',
  folder: 'rust',
  folderWorkspaceId: 'fw-rust',
  agent: 'codex',
  avatar: null,
  paused: false,
  notifications: { needsPermission: true, taskComplete: true, couldNotFinish: true },
  members: [],
  slack: null,
  linear: null,
  github: null,
  chatSessionId: 'home-session',
  createdAt: 1,
  updatedAt: 1
}

const ORIGIN = {
  botId: BOT.id,
  botHostId: BOT.hostId,
  botName: BOT.name,
  subsessionWorktreeId: 'wt-sub',
  itemUid: 'item-1',
  title: '修复四项桌面 UI 细节'
}

const NOW_MS = Date.parse('2026-12-16T12:00:18.000Z')
const CLOSES_AT = '2026-12-16T12:02:00.000Z'
const noop = (): void => {}

type HeaderState = 'closing' | 'running' | 'kept'

const STATES: Record<HeaderState, WorkerAutoCloseState> = {
  closing: { kept: false, closesAt: CLOSES_AT },
  running: { kept: false, closesAt: null },
  kept: { kept: true }
}

const ACTIONS = [
  ['新建对话', MessageSquarePlus],
  ['终端', SquareTerminal],
  ['分屏', SquareSplitVertical],
  ['聚焦', ScanLine],
  ['设置', Settings]
] as const

function FixtureActions(): React.JSX.Element {
  return (
    <>
      {ACTIONS.map(([label, Icon]) => (
        <Button
          key={label}
          type="button"
          variant="chat-tool-inset"
          size="icon-sm"
          aria-label={label}
        >
          <Icon className="size-4" />
        </Button>
      ))}
    </>
  )
}

function rectsOverlap(a: DOMRect, b: DOMRect): boolean {
  return (
    a.left < b.right - 0.5 &&
    b.left < a.right - 0.5 &&
    a.top < b.bottom - 0.5 &&
    b.top < a.bottom - 0.5
  )
}

function measureScene(frame: HTMLElement, width: number, state: HeaderState): void {
  const scene = frame.querySelector<HTMLElement>('[data-subsession-fixture]')!
  const header = scene.querySelector<HTMLElement>('[data-bot-subsession-header]')!
  const firstMessage = scene.querySelector<HTMLElement>('[data-fixture-first-message]')!
  const back = header.querySelector<HTMLElement>('[data-bot-subsession-return-button]')!
  const hint = header.querySelector<HTMLElement>('[data-bot-subsession-hint]')!
  const pill = header.querySelector<HTMLElement>('[data-bot-subsession-lifecycle]')!
  const separator = header.querySelector<HTMLElement>('[data-bot-subsession-separator]')!
  const actions = header.querySelector<HTMLElement>('[data-bot-subsession-actions]')!
  const actionButtons = [...actions.querySelectorAll<HTMLElement>('button')]
  if (scene.querySelectorAll('[data-bot-subsession-header]').length !== 1) {
    throw new Error(`Scene ${width}: expected exactly one unified header`)
  }
  if (scene.querySelector('.pane-title-bar')) {
    throw new Error(`Scene ${width}: ordinary pane title bar still rendered`)
  }
  if (
    scene.querySelector('[data-bot-subsession-return-bar]') ||
    scene.querySelector('.pane-top-banner')
  ) {
    throw new Error(`Scene ${width}: legacy return bar or auto-close banner still rendered`)
  }
  if (actionButtons.length !== ACTIONS.length) {
    throw new Error(
      `Scene ${width}: expected ${ACTIONS.length} action buttons, got ${actionButtons.length}`
    )
  }
  const headerRect = header.getBoundingClientRect()
  const firstRect = firstMessage.getBoundingClientRect()
  if (Math.round(headerRect.height) !== 40) {
    throw new Error(`Scene ${width}: header height is ${headerRect.height}, expected 40`)
  }
  const headerStyle = getComputedStyle(header)
  if (['absolute', 'fixed', 'sticky'].includes(headerStyle.position)) {
    throw new Error(`Scene ${width}: header is out of flow (${headerStyle.position})`)
  }
  if (Math.round(Number.parseFloat(headerStyle.borderBottomWidth)) < 1) {
    throw new Error(`Scene ${width}: header has no bottom border`)
  }
  if (!headerStyle.backgroundImage.includes('gradient')) {
    throw new Error(`Scene ${width}: header has no subtle gradient wash`)
  }
  if (headerRect.bottom > firstRect.top + 0.5) {
    throw new Error(
      `Scene ${width}: header bottom ${headerRect.bottom} overlaps first message top ${firstRect.top}`
    )
  }
  if (Math.abs(headerRect.width - scene.clientWidth) > 1) {
    throw new Error(
      `Scene ${width}: header width ${headerRect.width} does not fill scene ${scene.clientWidth}`
    )
  }
  for (const [name, element] of [
    ['scene', scene],
    ['header', header],
    ['actions', actions]
  ] as const) {
    if (element.scrollWidth > element.clientWidth + 1) {
      throw new Error(
        `Scene ${width}: ${name} overflows horizontally (${element.scrollWidth} > ${element.clientWidth})`
      )
    }
  }
  const segments = [back, hint, pill, separator, actions].filter(
    (element) => getComputedStyle(element).display !== 'none'
  )
  for (const segment of segments) {
    const rect = segment.getBoundingClientRect()
    if (
      rect.left < headerRect.left - 0.5 ||
      rect.right > headerRect.right + 0.5 ||
      rect.top < headerRect.top - 0.5 ||
      rect.bottom > headerRect.bottom + 0.5
    ) {
      throw new Error(`Scene ${width}: header segment escapes the header`)
    }
  }
  for (let i = 0; i < segments.length; i += 1) {
    for (let j = i + 1; j < segments.length; j += 1) {
      if (
        rectsOverlap(segments[i]!.getBoundingClientRect(), segments[j]!.getBoundingClientRect())
      ) {
        throw new Error(`Scene ${width}: header segments ${i}/${j} overlap`)
      }
    }
  }
  for (let i = 0; i < actionButtons.length; i += 1) {
    for (let j = i + 1; j < actionButtons.length; j += 1) {
      if (
        rectsOverlap(
          actionButtons[i]!.getBoundingClientRect(),
          actionButtons[j]!.getBoundingClientRect()
        )
      ) {
        throw new Error(`Scene ${width}: action buttons ${i}/${j} overlap`)
      }
    }
  }
  const expectedState = state === 'closing' ? 'closing' : state === 'running' ? 'running' : 'kept'
  if (pill.getAttribute('data-bot-subsession-lifecycle') !== expectedState) {
    throw new Error(
      `Scene ${width}: lifecycle is ${pill.getAttribute('data-bot-subsession-lifecycle')}`
    )
  }
  const keepOpen = header.querySelector<HTMLElement>('[data-worker-keep-open]')
  if (state === 'kept' ? keepOpen !== null : keepOpen === null) {
    throw new Error(`Scene ${width}: unexpected keep-open control for ${state}`)
  }
  if (!back.getAttribute('aria-label')) {
    throw new Error(`Scene ${width}: back button lacks an aria label`)
  }
  if (hint.textContent?.length === 0) {
    throw new Error(`Scene ${width}: hint text missing`)
  }
  frame.dataset.fixtureMeasurement = JSON.stringify({
    width,
    state,
    dark: document.documentElement.classList.contains('dark'),
    headerHeight: Math.round(headerRect.height),
    headerBottom: Math.round(headerRect.bottom),
    firstMessageTop: Math.round(firstRect.top),
    hintVisibility: getComputedStyle(hint).display === 'none' ? 'hidden' : 'shown',
    actionButtonWidth: Math.round(actionButtons[0]!.getBoundingClientRect().width),
    backWidth: Math.round(back.getBoundingClientRect().width),
    pillWidth: Math.round(pill.getBoundingClientRect().width),
    backgroundImage: headerStyle.backgroundImage
  })
}

function scene(width: number, initial: HeaderState) {
  function Scene(): React.JSX.Element {
    const [state, setState] = useState<WorkerAutoCloseState>(STATES[initial])
    return (
      <div
        data-subsession-fixture=""
        className="native-chat-appearance flex flex-col overflow-hidden rounded-xl border border-border bg-chat-canvas text-foreground"
        style={{ width }}
      >
        <BotSubsessionUnifiedHeaderView
          bot={BOT}
          origin={ORIGIN}
          state={state}
          nowMs={NOW_MS}
          environmentId={null}
          onKeepOpen={() => setState({ kept: true })}
          onReturn={noop}
          onDetail={noop}
          actions={<FixtureActions />}
        />
        <div data-fixture-first-message="" className="px-6 py-4">
          <div className="flex min-w-0 items-center gap-2 text-[13px]">
            <span className="inline-flex size-5 shrink-0 items-center justify-center rounded-full bg-callout-note text-[11px] text-background">
              R
            </span>
            <strong className="shrink-0">任务 Rust 迁移</strong>
            <span className="min-w-0 truncate text-muted-foreground">
              桌面 UI 四项细节打磨（底部更新按钮移位、顶栏模式切换统一对齐）
            </span>
          </div>
          <p className="mt-2 text-[13px] leading-5 text-foreground/90">
            已确认基线正确、工作区干净。正在按要求完成 4 项桌面 UI 细节打磨并验证首条消息完整可见。
          </p>
        </div>
      </div>
    )
  }
  return defineFixture({
    width: width + 32,
    setup: () => {
      void setRendererUiLanguage('zh')
    },
    render: () => <Scene />,
    interact: async (frame) => {
      await setRendererUiLanguage('zh')
      await new Promise<void>((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve()))
      )
      measureScene(frame, width, initial)
    }
  })
}

export const wideClosing = scene(1280, 'closing')
export const narrow560Closing = scene(560, 'closing')
export const narrow480Closing = scene(480, 'closing')
export const wideRunning = scene(1280, 'running')
export const wideKept = scene(1280, 'kept')
export const narrow480Running = scene(480, 'running')
export const narrow480Kept = scene(480, 'kept')
