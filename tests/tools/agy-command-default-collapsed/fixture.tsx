import { useState } from 'react'
import { createRoot } from 'react-dom/client'
import { TooltipProvider } from '@/components/ui/tooltip'
import { NativeChatAgentContext } from '@/components/native-chat/native-chat-agent-context'
import { NativeChatUserBubble } from '@/components/native-chat/messages/rows/NativeChatUserBubble'
import {
  NativeChatDisclosureContext,
  useNativeChatDisclosures
} from '@/components/native-chat/messages/disclosure/native-chat-disclosure-store'
import { NativeChatApprovalCard } from '@/components/native-chat/prompts/NativeChatApprovalCard'
import { NativeChatToolRun } from '@/components/native-chat/tools/runs/NativeChatToolRun'
import type {
  NativeChatToolCallBlock,
  NativeChatToolResultBlock
} from '../../../src/shared/native-chat/native-chat-types'
import '@/components/native-chat/antigravity/antigravity-chat-tokens.css'
import '@/components/native-chat/appearance/native-chat-appearance.css'
import './fixture.css'

const COMMAND =
  'pnpm exec oxlint src/renderer/src/components/native-chat/tools/lines/NativeChatToolLine.tsx --deny-warnings'

const readCall: NativeChatToolCallBlock = {
  type: 'tool-call',
  callId: 'read-1',
  name: 'read_file',
  input: { Path: 'src/renderer/src/components/native-chat/NativeChatSurface.tsx' },
  state: 'completed',
  durationMs: 80
}

const commandCall: NativeChatToolCallBlock = {
  type: 'tool-call',
  callId: 'cmd-1',
  name: 'run_command',
  input: { CommandLine: COMMAND },
  state: 'completed',
  exitCode: 0,
  durationMs: 1240
}

const commandResult: NativeChatToolResultBlock = {
  type: 'tool-result',
  callId: 'cmd-1',
  output: 'Found 0 warnings and 0 errors.\nFinished in 1.24s on 8 files.'
}

const LIVE_STARTED_AT = Date.now() - 4_000

const runningCall: NativeChatToolCallBlock = {
  type: 'tool-call',
  callId: 'cmd-live',
  name: 'run_command',
  input: { CommandLine: 'pnpm test src/renderer/src/components/native-chat' },
  state: 'running'
}

function DisclosureProvider({ children }: { children: React.ReactNode }): React.JSX.Element {
  const store = useNativeChatDisclosures()
  return (
    <NativeChatDisclosureContext.Provider value={store}>
      {children}
    </NativeChatDisclosureContext.Provider>
  )
}

function Fixture(): React.JSX.Element {
  const [choice, setChoice] = useState<string | null>(null)
  return (
    <TooltipProvider>
      <NativeChatAgentContext value="antigravity">
        <DisclosureProvider>
          <div
            className="native-chat-appearance bg-chat-canvas text-chat-foreground"
            data-native-chat-agent="antigravity"
            style={{ width: 760, padding: 24 }}
          >
            <div className="mb-3 flex justify-end">
              <NativeChatUserBubble>跑一下检查，别把输出铺满聊天。</NativeChatUserBubble>
            </div>
            <NativeChatToolRun
              blocks={[readCall, commandCall, commandResult]}
              expandSignal={false}
              activeTurnIsWorking={false}
              trailing={false}
              disclosureId="agy-settled"
            />
            <NativeChatToolRun
              blocks={[runningCall]}
              expandSignal={false}
              activeTurnIsWorking
              trailing
              disclosureId="agy-live"
              turnStartedAt={LIVE_STARTED_AT}
            />
            <NativeChatApprovalCard
              approval={{
                title: 'Run this command?',
                toolName: 'run_command',
                description: 'Check the chat tools',
                detail: JSON.stringify({ command: 'pnpm tc:web' }),
                options: [
                  { label: 'Allow', send: 'accept' },
                  { label: 'Deny', send: 'decline' }
                ]
              }}
              onChoose={setChoice}
            />
            <p data-approval-choice={choice ?? ''}>{choice ? `已选择 ${choice}` : ''}</p>
          </div>
        </DisclosureProvider>
      </NativeChatAgentContext>
    </TooltipProvider>
  )
}

const root = document.getElementById('root')
if (root) {
  createRoot(root).render(<Fixture />)
}
