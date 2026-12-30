import { EMPTY_SESSION_INSPECTOR } from '../../../../../../shared/session-inspector/session-inspector-types'
import { composerUsageFixture } from './composer-usage-fixture'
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
import {
  DEFAULT_LOCAL_TRANSLATION_SETTINGS,
  EMPTY_LOCAL_TRANSLATION_STATUS,
  type TranslationState
} from '../../../../../../shared/tavro-tools/chat-translation-contract'
import type { NativeChatContextUsageSummary } from '../../../../../../shared/native-chat/native-chat-context-usage-summary'
import { NativeChatTranslationToggle } from '../../translation/NativeChatTranslationToggle'
import { observeNativeChatTranslationState } from '../../translation/native-chat-translation-state'
import { NativeChatComposerActions } from './NativeChatComposerActions'
import { NativeChatComposerWorkspace } from './NativeChatComposerWorkspace'
import { assertComposerLayout } from './native-chat-composer-layout-check'

const noop = (): void => {}
const paint = (): Promise<void> =>
  new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())))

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
      currentValue: 'gemini-4-neon',
      choices: [{ value: 'gemini-4-neon', label: 'gemini-4-neon' }]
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
      currentValue: 'medium',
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

const initialTranslationState: TranslationState = {
  outgoing: false,
  incoming: false,
  mode: 'local',
  local: DEFAULT_LOCAL_TRANSLATION_SETTINGS,
  localStatus: EMPTY_LOCAL_TRANSLATION_STATUS,
  profiles: [],
  source: null,
  revision: 1
}

let translationState: TranslationState = initialTranslationState

function installTranslationPreview(): void {
  translationState = initialTranslationState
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

type FooterPreview = 'usage' | 'context' | 'group'

function ComposerLayoutPreview({
  narrow = false,
  preview
}: {
  narrow?: boolean
  preview?: FooterPreview
}): React.JSX.Element {
  return (
    <div
      data-composer-field
      className={`@container/composer-field native-chat-appearance bg-chat-pane ${narrow ? 'p-2' : 'p-4'}`}
    >
      <div className="native-chat-composer-gutter pt-2 pb-1">
        <div className="relative mx-auto w-full max-w-(--chat-content-max-width)">
          <div
            data-native-chat-dock-pinned
            className="group/composer native-chat-composer-card rounded-[1.25rem] border border-chat-composer-border bg-chat-composer-surface p-2 pb-3 shadow-[0_12px_36px_rgba(0,0,0,0.24),inset_0_1px_0_rgba(255,255,255,0.06)] backdrop-blur-xl"
          >
            <div className="min-h-10 px-2 py-1 text-sm leading-6 text-chat-foreground-strong">
              请整理本周的发布记录，列出需要确认的改动。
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
                agent="gemini"
              />
            </div>
          </div>
          <NativeChatComposerWorkspace
            terminalTabId="composer-layout-tab"
            contextUsage={
              preview === 'group'
                ? null
                : preview === 'context'
                  ? { ...contextUsage, estimated: true }
                  : contextUsage
            }
            structuredTransport={{
              worktreeId: worktree.id,
              runtimeEnvironmentId: null,
              usageSession:
                preview === 'group'
                  ? null
                  : {
                      sessionId: 'composer-layout-session',
                      agent: 'gemini',
                      modelLabel: 'gemini-4-neon',
                      memberName: preview ? 'Atlas' : undefined
                    },
              journalItems: preview === 'group' ? undefined : composerUsageFixture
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
  width = 860,
  preview
}: {
  preview?: FooterPreview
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
            agentSessionAgent: 'gemini',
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
      Reflect.set(window.api, 'sessionInspector', {
        getSessionInspector: async () => EMPTY_SESSION_INSPECTOR
      })
      useAppStore.setState((state) => ({
        settings: {
          ...getDefaultSettings('/home/fixture'),
          ...state.settings,
          machineName: 'MacBook Pro',
          uiLanguage: 'zh'
        }
      }))
    },
    render: () => (
      <div className={preview && preview !== 'group' ? 'bg-chat-pane pt-80' : undefined}>
        <ComposerLayoutPreview narrow={narrow} preview={preview} />
      </div>
    ),
    interact: async (frame) => {
      await setRendererUiLanguage('zh')
      await paint()
      if (!preview) {
        await assertComposerLayout(frame, { narrow, openTranslation })
      } else if (preview !== 'group') {
        const selector =
          preview === 'usage'
            ? '[data-composer-turn-telemetry]'
            : '[data-native-chat-context-usage]'
        frame.querySelector<HTMLButtonElement>(selector)!.click()
        await paint()
      }
    }
  })
}

export const zhClosed = layoutFixture({})
export const zhOpen = layoutFixture({ openTranslation: true })
export const zhNarrow = layoutFixture({ narrow: true, width: 360 })

export const zhBotUsage = layoutFixture({ preview: 'usage', width: 560 })
export const zhBotContext = layoutFixture({ preview: 'context', width: 520 })
export const zhGroup = layoutFixture({ preview: 'group', width: 560 })
