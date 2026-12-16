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

const PALETTE = {
  light: {
    headerBg: 'rgb(250, 250, 250)',
    headerBorder: 'rgb(228, 228, 231)',
    backBg: 'rgb(255, 255, 255)',
    backBorder: 'rgb(228, 228, 231)',
    backText: 'rgb(39, 39, 42)',
    pillBg: 'rgb(244, 244, 245)',
    pillBorder: 'rgb(228, 228, 231)',
    pillText: 'rgb(82, 82, 91)',
    actionText: 'rgb(24, 24, 27)',
    dots: {
      closing: 'rgb(217, 119, 6)',
      running: 'rgb(22, 163, 74)',
      kept: 'rgb(113, 113, 122)'
    }
  },
  dark: {
    headerBg: 'rgb(25, 28, 35)',
    headerBorder: 'rgb(42, 46, 57)',
    backBg: 'rgb(34, 38, 47)',
    backBorder: 'rgb(50, 55, 68)',
    backText: 'rgb(228, 228, 231)',
    pillBg: 'rgb(32, 35, 43)',
    pillBorder: 'rgb(46, 51, 64)',
    pillText: 'rgb(161, 161, 170)',
    actionText: 'rgb(244, 244, 245)',
    dots: {
      closing: 'rgb(251, 191, 36)',
      running: 'rgb(74, 222, 128)',
      kept: 'rgb(161, 161, 170)'
    }
  }
} as const

function relativeLuminance(rgb: [number, number, number]): number {
  const [r, g, b] = rgb.map((channel) => {
    const srgb = channel / 255
    return srgb <= 0.04045 ? srgb / 12.92 : ((srgb + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!
}

function contrastRatio(foreground: string, background: string): number {
  const parse = (color: string): [number, number, number] => {
    const match = /rgb\((\d+), (\d+), (\d+)\)/.exec(color)
    if (!match) {
      throw new Error(`Unexpected computed color: ${color}`)
    }
    return [Number(match[1]), Number(match[2]), Number(match[3])]
  }
  const a = relativeLuminance(parse(foreground))
  const b = relativeLuminance(parse(background))
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)
}

function expectColor(actual: string, expected: string, label: string): void {
  if (actual !== expected) {
    throw new Error(`${label}: expected ${expected}, got ${actual}`)
  }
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
  const dark = document.documentElement.classList.contains('dark')
  const palette = dark ? PALETTE.dark : PALETTE.light
  expectColor(headerStyle.backgroundColor, palette.headerBg, `Scene ${width}: header background`)
  expectColor(headerStyle.borderBottomColor, palette.headerBorder, `Scene ${width}: header border`)
  if (headerStyle.backgroundImage !== 'none') {
    throw new Error(`Scene ${width}: header still has a gradient wash`)
  }
  const backStyle = getComputedStyle(back)
  expectColor(backStyle.backgroundColor, palette.backBg, `Scene ${width}: back background`)
  expectColor(backStyle.borderTopColor, palette.backBorder, `Scene ${width}: back border`)
  expectColor(backStyle.borderTopWidth, '1px', `Scene ${width}: back border width`)
  expectColor(backStyle.color, palette.backText, `Scene ${width}: back text`)
  const pillStyle = getComputedStyle(pill)
  expectColor(pillStyle.backgroundColor, palette.pillBg, `Scene ${width}: pill background`)
  expectColor(pillStyle.borderTopColor, palette.pillBorder, `Scene ${width}: pill border`)
  expectColor(pillStyle.color, palette.pillText, `Scene ${width}: pill status text`)
  const dot = pill.querySelector<HTMLElement>('[data-bot-subsession-status-dot]')!
  expectColor(
    getComputedStyle(dot).backgroundColor,
    palette.dots[state],
    `Scene ${width}: status dot`
  )
  const dotRect = dot.getBoundingClientRect()
  if (Math.round(dotRect.width) !== 6 || Math.round(dotRect.height) !== 6) {
    throw new Error(
      `Scene ${width}: status dot is ${dotRect.width}x${dotRect.height}, expected 6x6`
    )
  }
  const action = header.querySelector<HTMLElement>('[data-worker-keep-open]')
  if (action) {
    expectColor(getComputedStyle(action).color, palette.actionText, `Scene ${width}: action text`)
    const actionContrast = contrastRatio(getComputedStyle(action).color, palette.pillBg)
    if (actionContrast < 4.5) {
      throw new Error(`Scene ${width}: action text contrast ${actionContrast.toFixed(2)} < 4.5`)
    }
  }
  const backContrast = contrastRatio(backStyle.color, palette.backBg)
  const pillContrast = contrastRatio(pillStyle.color, palette.pillBg)
  const hintStyle = getComputedStyle(hint)
  const hintContrast =
    hintStyle.display === 'none' ? null : contrastRatio(hintStyle.color, palette.headerBg)
  for (const [label, value] of [
    ['back', backContrast],
    ['pill status', pillContrast],
    ['hint', hintContrast]
  ] as const) {
    if (value !== null && value < 4.5) {
      throw new Error(`Scene ${width}: ${label} contrast ${value.toFixed(2)} < 4.5`)
    }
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
    dark,
    headerHeight: Math.round(headerRect.height),
    headerBottom: Math.round(headerRect.bottom),
    firstMessageTop: Math.round(firstRect.top),
    hintVisibility: hintStyle.display === 'none' ? 'hidden' : 'shown',
    actionButtonWidth: Math.round(actionButtons[0]!.getBoundingClientRect().width),
    backWidth: Math.round(back.getBoundingClientRect().width),
    pillWidth: Math.round(pill.getBoundingClientRect().width),
    headerBackground: headerStyle.backgroundColor,
    backBackground: backStyle.backgroundColor,
    pillBackground: pillStyle.backgroundColor,
    dotColor: getComputedStyle(dot).backgroundColor,
    contrast: {
      back: Number(backContrast.toFixed(2)),
      pillStatus: Number(pillContrast.toFixed(2)),
      action: action
        ? Number(contrastRatio(getComputedStyle(action).color, palette.pillBg).toFixed(2))
        : null,
      hint: hintContrast === null ? null : Number(hintContrast.toFixed(2))
    }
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
          <div className="flex min-w-0 items-center gap-2 text-xs">
            <span className="inline-flex size-5 shrink-0 items-center justify-center rounded-full bg-callout-note text-2xs text-background">
              R
            </span>
            <strong className="shrink-0">任务 Rust 迁移</strong>
            <span className="min-w-0 truncate text-muted-foreground">
              桌面 UI 四项细节打磨（底部更新按钮移位、顶栏模式切换统一对齐）
            </span>
          </div>
          <p className="mt-2 text-xs leading-5 text-foreground/90">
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
