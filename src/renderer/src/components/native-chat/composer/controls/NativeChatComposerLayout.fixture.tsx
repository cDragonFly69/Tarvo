import { defineFixture } from '../../../../component-fixtures/component-fixture'
import { getDefaultSettings } from '../../../../../../shared/tavro-profiles/constants'
import { setRendererUiLanguage } from '@/i18n/i18n'
import { useAppStore } from '@/store'
import type { Repo } from '../../../../../../shared/repository/repo-types'
import type { Worktree } from '../../../../../../shared/worktree/types'
import type {
  SessionOptionDescriptor,
  SessionOptionsSurface
} from '../../../../../../shared/native-chat/input/native-chat-session-options'
import type { TranslationState } from '../../../../../../shared/tavro-tools/chat-translation-contract'
import type { NativeChatContextUsageSummary } from '../../../../../../shared/native-chat/native-chat-context-usage-summary'
import { NativeChatTranslationToggle } from '../../translation/NativeChatTranslationToggle'
import { observeNativeChatTranslationState } from '../../translation/native-chat-translation-state'
import { NativeChatComposerActions } from './NativeChatComposerActions'
import { NativeChatComposerWorkspace } from './NativeChatComposerWorkspace'

const noop = (): void => {}
const paint = (): Promise<void> =>
  new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())))
const wait = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))

const snapshot: SessionOptionDescriptor[] = [
  {
    id: 'model',
    label: 'Model',
    category: 'model',
    transport: 'agent-session',
    valueSource: 'applied',
    modelPicked: true,
    settable: true,
    kind: {
      type: 'select',
      currentValue: 'gpt-6',
      choices: [{ value: 'gpt-6', label: 'GPT-6' }]
    }
  },
  {
    id: 'effort',
    label: 'Effort',
    category: 'thought_level',
    transport: 'agent-session',
    valueSource: 'applied',
    settable: true,
    kind: {
      type: 'select',
      currentValue: 'high',
      choices: [
        { value: 'low', label: 'Low' },
        { value: 'medium', label: 'Medium' },
        { value: 'high', label: 'High' }
      ]
    }
  },
  {
    id: 'permissionMode',
    label: 'Permissions',
    category: 'mode',
    transport: 'agent-session',
    valueSource: 'applied',
    settable: true,
    kind: {
      type: 'select',
      currentValue: 'ask',
      choices: [
        { value: 'ask', label: 'Ask for approval' },
        { value: 'accept-edits', label: 'Accept edits' },
        { value: 'auto', label: 'Approve for me' },
        { value: 'full-access', label: 'Full access' }
      ]
    }
  }
]

const surface: SessionOptionsSurface = {
  getSnapshot: () => snapshot,
  subscribe: () => noop,
  setOption: async () => ({ snapshot }),
  invokeAction: async () => ({ snapshot })
}

const telemetry = {
  cacheReadTokens: 24_800,
  cacheHitPercent: 92,
  outputTokens: 684,
  durationMs: 10_000,
  tokensPerSecond: 68.4
}

const contextUsage: NativeChatContextUsageSummary = {
  usedTokens: 98_000,
  windowTokens: 258_400,
  percentage: 38,
  estimated: false,
  rows: []
}

const repo: Repo = {
  id: 'composer-layout-repo',
  path: '/preview/Tavro',
  displayName: 'Tavro',
  badgeColor: '',
  addedAt: 1,
  kind: 'git',
  executionHostId: 'local'
}

const worktree: Worktree = {
  id: `${repo.id}::${repo.path}`,
  repoId: repo.id,
  hostId: 'local',
  instanceId: 'composer-layout-instance',
  path: repo.path,
  displayName: 'Tavro',
  branch: 'main',
  head: 'a1b2c3d4e5f6',
  isBare: false,
  isMainWorktree: true,
  comment: '',
  linkedIssue: null,
  linkedPR: null,
  linkedLinearIssue: null,
  isArchived: false,
  isUnread: false,
  isPinned: false,
  sortOrder: 0,
  lastActivityAt: 1
}

let translationState: TranslationState = {
  outgoing: false,
  incoming: false,
  profiles: [],
  source: null,
  revision: 1
}

function installTranslationPreview(): void {
  translationState = { outgoing: false, incoming: false, profiles: [], source: null, revision: 1 }
  observeNativeChatTranslationState(translationState)
  Reflect.set(window.api, 'nativeChatTranslation', {
    state: async () => translationState,
    setFlag: async (direction: 'outgoing' | 'incoming', enabled: boolean) => {
      translationState = {
        ...translationState,
        [direction]: enabled,
        revision: translationState.revision + 1
      }
      observeNativeChatTranslationState(translationState)
      return translationState
    },
    onChanged: () => noop,
    cancel: async () => {}
  })
}

function ComposerLayoutPreview({ narrow = false }: { narrow?: boolean }): React.JSX.Element {
  return (
    <div
      data-composer-field
      className={`@container/composer-field native-chat-appearance bg-chat-pane ${narrow ? 'p-2' : 'p-4'}`}
    >
      <div className="native-chat-composer-gutter pt-2 pb-1.5">
        <div className="relative mx-auto w-full max-w-(--chat-content-max-width)">
          <div
            data-native-chat-dock-pinned
            className="group/composer native-chat-composer-card rounded-[1.25rem] border border-chat-composer-border bg-chat-composer-surface p-2 pb-3 shadow-[0_12px_36px_rgba(0,0,0,0.24),inset_0_1px_0_rgba(255,255,255,0.06)] backdrop-blur-xl"
          >
            <div className="min-h-10 px-2 py-1 text-sm leading-6 text-chat-foreground-strong">
              帮我按图 2 精简输入框控件，并把底部微指标行收紧一点。
            </div>
            <div className="flex flex-wrap items-center gap-2 pt-2">
              <NativeChatComposerActions
                attachDisabled={false}
                dictationDisabled={false}
                sendDisabled={false}
                isWorking={false}
                isDictating={false}
                isDictationHoldMode={false}
                onAttach={noop}
                onDictationToggle={noop}
                onDictationHoldStart={noop}
                onDictationHoldEnd={noop}
                onSend={noop}
                sessionOptionsSurface={surface}
                sessionOptionsSnapshot={snapshot}
                translationControl={
                  <NativeChatTranslationToggle
                    sessionId="composer-layout-session"
                    scope="composer-layout-scope"
                  />
                }
                agent="codex"
              />
            </div>
          </div>
          <NativeChatComposerWorkspace
            terminalTabId="composer-layout-tab"
            contextUsage={contextUsage}
            structuredTransport={{
              worktreeId: worktree.id,
              runtimeEnvironmentId: null,
              turnTelemetry: telemetry
            }}
          />
        </div>
      </div>
    </div>
  )
}

function layoutFixture({
  narrow = false,
  openTranslation = false,
  width = 860
}: {
  narrow?: boolean
  openTranslation?: boolean
  width?: number
}) {
  return defineFixture({
    width,
    store: {
      settings: {
        ...getDefaultSettings('/home/fixture'),
        machineName: 'MacBook Pro',
        uiLanguage: 'zh'
      },
      repos: [repo],
      worktreesByRepo: { [repo.id]: [worktree] },
      unifiedTabsByWorktree: {
        [worktree.id]: [
          {
            id: 'composer-layout-tab',
            entityId: 'composer-layout-session',
            contentType: 'agent-session',
            agentSessionAgent: 'codex',
            worktreeId: worktree.id,
            groupId: 'preview',
            executionHostId: 'local',
            label: 'Chat',
            customLabel: null,
            color: null,
            sortOrder: 0,
            createdAt: 1
          }
        ]
      }
    },
    setup: () => {
      installTranslationPreview()
      useAppStore.setState((state) => ({
        settings: {
          ...getDefaultSettings('/home/fixture'),
          ...state.settings,
          machineName: 'MacBook Pro',
          uiLanguage: 'zh'
        }
      }))
    },
    render: () => <ComposerLayoutPreview narrow={narrow} />,
    interact: async (frame) => {
      await setRendererUiLanguage('zh')
      await paint()
      const card = frame.querySelector<HTMLElement>('[data-native-chat-dock-pinned]')!
      const gutter = frame.querySelector<HTMLElement>('.native-chat-composer-gutter')!
      const footer = frame.querySelector<HTMLElement>('[data-composer-workspace-footer]')!
      const cardBox = card.getBoundingClientRect()
      const footerBox = footer.getBoundingClientRect()
      const gutterBox = gutter.getBoundingClientRect()
      const topGap = footerBox.top - cardBox.bottom
      const bottomGap = gutterBox.bottom - footerBox.bottom
      if (Math.abs(topGap - 4) > 0.6) {
        throw new Error(`Expected a 4px gap above the metrics row, got ${topGap}px`)
      }
      if (Math.abs(footerBox.height - 26) > 0.6) {
        throw new Error(`Expected a 26px metrics row, got ${footerBox.height}px`)
      }
      if (Math.abs(bottomGap - 6) > 0.6) {
        throw new Error(`Expected a 6px gap below the metrics row, got ${bottomGap}px`)
      }
      const send = frame.querySelector<HTMLElement>('[data-composer-action-state="send"]')!
      const sendBox = send.getBoundingClientRect()
      if (Math.abs(sendBox.width - 30) > 0.6 || Math.abs(sendBox.height - 30) > 0.6) {
        throw new Error(`Expected a 30px send button, got ${sendBox.width}x${sendBox.height}`)
      }
      const permission = frame.querySelector<HTMLElement>(
        '[data-composer-control="permissions"] button'
      )!
      if (Math.abs(permission.getBoundingClientRect().height - 30) > 0.6) {
        throw new Error('Expected a 30px permission badge')
      }
      const mic = frame.querySelector<HTMLElement>('[data-composer-control="dictation"] button')!
      if (Math.abs(mic.getBoundingClientRect().height - 30) > 0.6) {
        throw new Error('Expected a 30px dictation button')
      }
      const model = frame.querySelector<HTMLElement>('[data-composer-control="model"] button')!
      if (Math.abs(model.getBoundingClientRect().height - 30) > 0.6) {
        throw new Error('Expected a 30px model trigger')
      }
      const contextRing = frame.querySelector<HTMLElement>('[data-native-chat-context-usage]')
      if (!contextRing?.hasAttribute('data-native-chat-context-usage-compact')) {
        throw new Error('The context ring must render inside the metrics row')
      }
      if (!footer.contains(contextRing)) {
        throw new Error('The context ring must stay in the footer, not the toolbar')
      }
      const translation = frame.querySelector<HTMLButtonElement>(
        '[data-composer-control="translation"] button'
      )!
      const closedWidth = translation.getBoundingClientRect().width
      if (Math.abs(closedWidth - 30) > 0.6) {
        throw new Error(`Expected a 30px closed translation button, got ${closedWidth}px`)
      }
      if (openTranslation) {
        translation.click()
        await wait(260)
        if (translation.getAttribute('aria-pressed') !== 'true') {
          throw new Error('Clicking translation must switch it on')
        }
        if (!translation.textContent?.includes('中→英')) {
          throw new Error('The open translation pill must name its language pair')
        }
        if (translation.getBoundingClientRect().width <= closedWidth + 20) {
          throw new Error('The open translation pill must grow to fit its label')
        }
      }
      const host = frame.querySelector<HTMLElement>('[data-composer-field]')!
      if (host.scrollWidth > host.clientWidth + 1) {
        throw new Error('The composer must not overflow horizontally')
      }
      const cardRect = card.getBoundingClientRect()
      for (const selector of [
        '[data-composer-action-state="send"]',
        '[data-composer-control="attach"] button',
        '[data-composer-control="permissions"] button'
      ]) {
        const box = host.querySelector<HTMLElement>(selector)?.getBoundingClientRect()
        if (box && (box.left < cardRect.left - 1 || box.right > cardRect.right + 1)) {
          throw new Error(`${selector} must stay inside the composer card`)
        }
      }
      if (narrow) {
        if (!host.querySelector('[data-compact="true"]')) {
          throw new Error('The narrow composer must use compact toolbar mode')
        }
      }
    }
  })
}

export const zhClosed = layoutFixture({})
export const zhOpen = layoutFixture({ openTranslation: true })
export const zhNarrow = layoutFixture({ narrow: true, width: 360 })
