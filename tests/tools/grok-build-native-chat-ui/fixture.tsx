import { useState } from 'react'
import { createRoot } from 'react-dom/client'
import { TooltipProvider } from '@/components/ui/tooltip'
import { i18n } from '@/i18n/i18n'
import zh from '@/i18n/locales/zh.json'
import { NativeChatAgentContext } from '@/components/native-chat/native-chat-agent-context'
import { NativeChatUserBubble } from '@/components/native-chat/messages/rows/NativeChatUserBubble'
import { NativeChatReasoningRow } from '@/components/native-chat/messages/reasoning/NativeChatReasoningRow'
import {
  NativeChatDisclosureContext,
  useNativeChatDisclosures
} from '@/components/native-chat/messages/disclosure/native-chat-disclosure-store'
import { NativeChatToolRun } from '@/components/native-chat/tools/runs/NativeChatToolRun'
import { NativeChatApprovalCard } from '@/components/native-chat/prompts/NativeChatApprovalCard'
import type {
  NativeChatBlock,
  NativeChatMessage
} from '../../../src/shared/native-chat/native-chat-types'
import '@/components/native-chat/appearance/native-chat-appearance.css'
import './fixture.css'

const PATH = '/workspace/.grok/skills/og/SKILL.md'
const STARTED = Date.now() - 33_000

const readCall: NativeChatBlock = {
  type: 'tool-call',
  callId: 'read-1',
  name: 'Read',
  state: 'completed',
  input: { file_path: PATH }
}

const readResult: NativeChatBlock = {
  type: 'tool-result',
  callId: 'read-1',
  output: 'name: grok-build\n'
}

const searchCall: NativeChatBlock = {
  type: 'tool-call',
  callId: 'search-1',
  name: 'Grep',
  state: 'completed',
  input: { pattern: 'dashboard' }
}

function thoughtMessage(id: string): NativeChatMessage {
  return {
    id,
    role: 'reasoning',
    source: 'transcript',
    state: 'completed',
    timestamp: STARTED,
    completedAt: STARTED + 11_000,
    journalRevision: 1,
    blocks: [{ type: 'text', text: '先核对现有间距，再决定颜色要不要收一点。' }]
  }
}

function DisclosureProvider({ children }: { children: React.ReactNode }): React.JSX.Element {
  const store = useNativeChatDisclosures()
  return (
    <NativeChatDisclosureContext.Provider value={store}>
      {children}
    </NativeChatDisclosureContext.Provider>
  )
}

function Scene({
  scene,
  live,
  dark
}: {
  scene: string
  live: boolean
  dark: boolean
}): React.JSX.Element {
  const [choice, setChoice] = useState<string | null>(null)
  return (
    <div className={dark ? 'dark' : undefined} data-scene={scene}>
      <div
        className="native-chat-appearance bg-chat-canvas text-chat-foreground"
        style={{ width: 720, padding: 28 }}
      >
        <div className="mb-4 flex justify-end">
          <NativeChatUserBubble>把仪表盘的间距和颜色收一收，读起来轻松一点。</NativeChatUserBubble>
        </div>
        <p className="mb-3 text-sm leading-relaxed text-chat-foreground">
          我先看现有布局，再把工具调用收成一行。
        </p>
        <NativeChatReasoningRow
          message={thoughtMessage(scene)}
          markdown="先核对现有间距，再决定颜色要不要收一点。"
        />
        <NativeChatToolRun
          blocks={[readCall, readResult, searchCall]}
          expandSignal={false}
          activeTurnIsWorking={live}
          trailing={live}
          disclosureId={`${scene}-run`}
          turnStartedAt={STARTED}
          turnWorkedSeconds={live ? null : 33}
        />
        <div className="mt-3">
          <NativeChatApprovalCard
            approval={{
              title: '运行这条命令？',
              toolName: 'run_command',
              description: '检查聊天页面',
              detail: JSON.stringify({ command: 'pnpm tc:web' }),
              options: [
                { label: '允许', send: 'accept' },
                { label: '拒绝', send: 'decline' }
              ]
            }}
            onChoose={setChoice}
          />
        </div>
        <p data-approval-choice={choice ?? ''} />
      </div>
    </div>
  )
}

function Fixture(): React.JSX.Element {
  return (
    <TooltipProvider>
      <NativeChatAgentContext value="grok">
        <DisclosureProvider>
          <div className="flex flex-col gap-8 bg-neutral-200 p-6">
            <Scene scene="light-live" live dark={false} />
            <Scene scene="dark-settled" live={false} dark />
          </div>
        </DisclosureProvider>
      </NativeChatAgentContext>
    </TooltipProvider>
  )
}

const root = document.getElementById('root')
if (root) {
  i18n.addResourceBundle('zh', 'translation', zh, true, true)
  void i18n.changeLanguage('zh').then(() => {
    createRoot(root).render(<Fixture />)
  })
}
