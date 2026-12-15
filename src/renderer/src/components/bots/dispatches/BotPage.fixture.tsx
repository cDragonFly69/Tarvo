import { defineFixture } from '../../../component-fixtures/component-fixture'
import {
  fixtureCos,
  fixtureWorker,
  botPanelPage,
  stubBotPanel
} from '../../../component-fixtures/fixture-bot-panel'
import { setRendererUiLanguage } from '@/i18n/i18n'
import { makeTestBotItem } from '../../../../../shared/bots/bot-item.test-fixture'
import type {
  SessionOptionDescriptor,
  SessionOptionsSurface
} from '../../../../../shared/native-chat/input/native-chat-session-options'
import type { BotItemEvent } from '../../../../../shared/bots/bot-items'
import { NativeChatPaneHeader } from '../../native-chat/pane/actions/NativeChatPaneHeader'
import { folderWorkspaceKey } from '../../../../../shared/workspace/identity/workspace-scope'
import { BotPageScope } from './BotStage'
import { BotDispatchesDrawer } from './BotDispatchesDrawer'
import { BotInlineDispatchesBar } from './BotInlineDispatchesBar'
import { BotComposerNeedsYouBar } from './BotComposerNeedsYouBar'
import { useBotActivity } from '../use-bot-activity'
import { BotItemActivityContext } from '../items/BotItemWorkers'
import { BotItemPaneFrame } from '../items/BotItemPane'
import { BotItemBody } from '../items/BotItemView'
import { MessageRow } from '../../native-chat/messages/rows/NativeChatMessageRow'
import { NativeChatComposerActions } from '../../native-chat/composer/controls/NativeChatComposerActions'
import { useState } from 'react'

const bot = { ...fixtureCos, name: 'Rust 迁移', chatSessionId: 'chat-cos' }
const home = folderWorkspaceKey(bot.folderWorkspaceId)
const tab = {
  id: 'bot-home',
  entityId: bot.chatSessionId,
  worktreeId: home,
  groupId: 'home-group',
  executionHostId: bot.hostId,
  contentType: 'agent-session',
  agentSessionAgent: 'codex',
  label: 'Home',
  customLabel: null,
  color: null,
  sortOrder: 0,
  createdAt: 1,
  isPinned: true
} as const
const now = Date.now()
const title = '修复会话右键菜单，排查 claude/kernex 自动跳转 Claude CLI 的原因'
const item = makeTestBotItem(1, {
  title,
  status: 'working',
  description: '检查两种工作区菜单的点击行为，以及选择模型后的会话归属。',
  doneMeans: '普通项目和工作树都能打开菜单，保留原有模型来源。',
  createdAt: now - 120000,
  links: [
    {
      kind: 'dispatch',
      ref: 'a',
      latest: null,
      title,
      state: 'working',
      host: null,
      startedAt: now - 120000,
      settledAt: null,
      report: null,
      pr: null
    }
  ]
})
const events: BotItemEvent[] = [
  {
    id: '1',
    kind: 'made',
    at: now - 120001,
    data: { status: 'working' },
    actor: { kind: 'owner' }
  },
  { id: '2', kind: 'status', at: now - 119999, data: { to: 'working' }, actor: { kind: 'owner' } },
  {
    id: '3',
    kind: 'commented',
    at: now - 60000,
    data: { text: '保留当前会话，先对照普通项目和工作树的菜单入口。' },
    actor: { kind: 'owner' }
  }
]
const noop = (): void => {}
const snapshot: SessionOptionDescriptor[] = [
  {
    id: 'model',
    label: 'Model',
    category: 'model',
    transport: 'agent-session',
    valueSource: 'applied',
    settable: true,
    kind: {
      type: 'select',
      currentValue: 'gpt-5.5',
      choices: [{ value: 'gpt-5.5', label: 'GPT-5.5' }]
    }
  }
]
const surface: SessionOptionsSurface = {
  getSnapshot: () => snapshot,
  subscribe: () => noop,
  setOption: async () => ({ snapshot }),
  invokeAction: async () => ({ snapshot })
}

function Detail() {
  return (
    <BotItemActivityContext value={useBotActivity(bot)}>
      <BotItemPaneFrame
        walk={{
          uid: item.uid,
          place: { index: 1, total: 3 },
          pending: false,
          failed: false,
          canStep: (d) => d > 0,
          open: noop,
          step: noop,
          retry: noop,
          markGone: noop,
          close: () => null
        }}
        offline={false}
        onBack={noop}
      >
        {({ comment }) => (
          <BotItemBody
            bot={bot}
            item={item}
            commentRef={comment}
            view={{
              item,
              events,
              eventsRead: true,
              hasEarlier: false,
              failed: false,
              deleted: false,
              loadEarlier: noop,
              retry: noop
            }}
          />
        )}
      </BotItemPaneFrame>
    </BotItemActivityContext>
  )
}
function Page({ panel, attention }: { panel: number; attention: boolean }) {
  const [list, setList] = useState(attention)
  return (
    <div
      data-page=""
      className="flex bg-background text-foreground"
      style={{ height: panel === 420 ? 844 : 736 }}
    >
      <BotPageScope bot={bot}>
        <div className="native-chat-appearance flex min-w-0 flex-1 flex-col [container-type:size]">
          <NativeChatPaneHeader
            tabId={tab.id}
            worktreeId={home}
            groupId={tab.groupId}
            nativeChat={{ sessionId: bot.chatSessionId, agent: 'codex' }}
            focused
            colorScheme={undefined}
            handOff={{ open: noop, disabled: false }}
          />
          <BotInlineDispatchesBar bot={bot} />
          <div className="mx-auto flex w-full max-w-(--chat-content-max-width) flex-1 flex-col gap-6 px-6 pt-8">
            <MessageRow
              message={{
                id: 'a',
                role: 'user',
                timestamp: now - 120000,
                source: 'transcript',
                blocks: [
                  {
                    type: 'text',
                    text: '先查右键菜单，同时看一下刚才的断线日志。\nCodex is retrying: Reconnecting… 5/5\nunexpected status 502 Bad Gateway\nresponseStreamDisconnected'
                  }
                ]
              }}
              expandSignal={false}
              onScrollMessageToTop={noop}
            />
            <MessageRow
              message={{
                id: 'b',
                role: 'assistant',
                timestamp: now - 60000,
                source: 'transcript',
                blocks: [
                  {
                    type: 'text',
                    text: '我会先对照普通项目和工作树的菜单入口，再核对当前会话的模型来源。'
                  }
                ]
              }}
              expandSignal={false}
              onScrollMessageToTop={noop}
            />
          </div>
          <div className="mx-auto w-full max-w-(--chat-content-max-width) px-6 pb-5">
            <BotComposerNeedsYouBar bot={bot} />
            <div data-composer-field="">
              <div className="rounded-xl border border-chat-composer-border bg-chat-composer-surface p-3">
                <div className="mb-4 px-1 text-sm text-muted-foreground">给 Rust 迁移发消息…</div>
                <NativeChatComposerActions
                  sessionOptionsSurface={surface}
                  sessionOptionsSnapshot={snapshot}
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
                  agent="codex"
                />
              </div>
            </div>
          </div>
        </div>
      </BotPageScope>
      <div
        data-panel=""
        className="flex min-w-0 flex-col border-l border-border"
        style={{ width: panel }}
      >
        {list ? (
          <BotDispatchesDrawer
            bot={bot}
            onItem={() => setList(false)}
            onOverview={() => setList(false)}
          />
        ) : (
          <Detail />
        )}
      </div>
    </div>
  )
}
function page(width: number, panel: number, attention = false) {
  return defineFixture({
    width,
    store: {
      ...botPanelPage(true, null),
      workspaceSessionReady: true,
      unifiedTabsByWorktree: { [home]: [tab] },
      groupsByWorktree: {
        [home]: [{ id: tab.groupId, worktreeId: home, activeTabId: tab.id, tabOrder: [tab.id] }]
      },
      activeGroupIdByWorktree: { [home]: tab.groupId },
      layoutByWorktree: { [home]: { type: 'leaf', groupId: tab.groupId } }
    },
    setup: stubBotPanel(
      {
        workers: [
          {
            ...fixtureWorker('a', '会话右键菜单与 CLI 跳转', 'working'),
            worker: {
              dispatchId: 'a',
              taskId: '1',
              runId: 'first',
              title,
              agent: 'codex',
              state: 'working',
              liveness: 'live',
              host: 'local',
              worktreeId: null,
              paneKey: null,
              chatSessionId: 'worker-a',
              startedAt: now - 120000,
              settledAt: null,
              progressNote: '正在核对右键菜单事件和会话模型来源'
            }
          },
          fixtureWorker('b', '工作区模型来源', attention ? 'permission' : 'working')
        ],
        inProgress: [],
        completed: [
          '核对启动阶段耗时',
          '检查输入框附件布局',
          '调整会话标签间距',
          '核对项目记忆检索',
          '检查插件配置保存',
          '验证字体缩放'
        ].map((label, i) => fixtureWorker(`done${i}`, label, 'done')),
        automations: [],
        waits: []
      },
      bot,
      [],
      [item]
    ),
    render: () => <Page panel={panel} attention={attention} />,
    interact: async (frame) => {
      await setRendererUiLanguage('zh')
      const paint = () =>
        new Promise<void>((resolve) =>
          requestAnimationFrame(() => requestAnimationFrame(() => resolve()))
        )
      await paint()
      const page = frame.querySelector<HTMLElement>('[data-page]')!
      if (!page.querySelector('[data-bot-dispatches-trigger]')) {
        throw new Error('Missing dispatches in native header')
      }
      const toggle = page.querySelector<HTMLButtonElement>('[data-bot-inline-dispatches-toggle]')
      if (!toggle) {
        throw new Error('Missing active dispatches')
      }
      toggle.click()
      await paint()
      if (page.querySelectorAll('[data-bot-inline-dispatch-row]').length !== 2) {
        throw new Error('Unexpected active dispatches')
      }
      if (Boolean(page.querySelector('[data-bot-composer-needs-you]')) !== attention) {
        throw new Error('Unexpected reminder')
      }
      const error = page.querySelector<HTMLDetailsElement>('details.group\\/error')
      if (!error || error.open) {
        throw new Error('Expected a collapsed log')
      }
      error.open = true
      await paint()
      error.open = false
      if (!attention) {
        toggle.click()
        const tabs = page.querySelectorAll<HTMLElement>('[role=tab]')
        tabs[1]?.focus()
        await paint()
        tabs[0]?.focus()
        await paint()
        tabs[0]?.blur()
      }
      for (const node of page.querySelectorAll<HTMLElement>(
        '[data-panel],[data-bot-item-pane],[data-bot-dispatches-drawer],.native-chat-appearance,[role=region],[data-bot-inline-dispatches],[data-composer-field]'
      )) {
        if (node.scrollWidth > node.clientWidth + 1) {
          throw new Error(
            `Width overflow ${node.outerHTML.slice(0, 100)} ${node.scrollWidth}/${node.clientWidth}`
          )
        }
      }
    }
  })
}
export const wide = page(1248, 420)
export const narrow = page(936, 368, true)
export const narrowDetail = page(936, 368)
