import { Profiler, useCallback, useMemo, useRef, useState } from 'react'
import { defineFixture } from '../../component-fixtures/component-fixture'
import { Button } from '../ui/button'
import type { AgentJournalRenderItem } from '../../../../shared/agent-session/journal/agent-session-journal-types'
import { noteRevisedInPlace } from '../../../../shared/agent-session/view/revised-in-place-lists'
import {
  noteStreamedTextProjection,
  noteStreamedTextRevision
} from '../../../../shared/agent-session/view/structured-agent-session-streamed-text-rows'
import { createDesktopStructuredAgentSessionMessageProjection } from './conversation/projection/structured-agent-session-message-projection'
import { NativeChatMessageList } from './NativeChatMessageList'
import { NativeChatPromptEditor } from './composer/editor/NativeChatPromptEditor'
import type { NativeChatComposerInput } from './composer/editor/native-chat-composer-input'
import { useNativeChatDraft } from './drafts/use-native-chat-draft'

const EMPTY: never[] = []
const NOT_COMPOSING = () => false
const IGNORE_SELECTION = () => {}
const ROW_COUNT = 8192
const NO_OLDER_HISTORY = async () => 'exhausted' as const

function journal(session: string): AgentJournalRenderItem[] {
  const start = performance.now()
  const items: AgentJournalRenderItem[] = Array.from({ length: ROW_COUNT }, (_, index) => ({
    itemId: `${session}-${index}`,
    revision: 0,
    sequence: index + 1,
    observedAt: Date.parse('2026-12-04T08:00:00Z') + index,
    body: {
      kind: 'message',
      role: index % 2 === 0 ? 'user' : 'assistant',
      blocks: [
        {
          type: 'text',
          text: `${session} ${index}: synthetic long conversation. **Review** the next bounded update.`
        }
      ]
    }
  }))
  performance.measure('native-chat-fixture:journal', { start })
  return items
}

function recordCommit(id: string, phase: string, actualDuration: number): void {
  performance.mark(`native-chat-fixture:${id}`, { detail: { phase, actualDuration } })
}

function Composer({ session }: { session: string }): React.JSX.Element {
  const inputRef = useRef<NativeChatComposerInput | null>(null)
  const scopeKey = `performance-fixture:${session}`
  const { draft, setDraft } = useNativeChatDraft(scopeKey, NOT_COMPOSING)
  const onChange = useCallback(
    (input: NativeChatComposerInput) => setDraft(input.value),
    [setDraft]
  )
  return (
    <div className="border-t border-border p-4">
      <NativeChatPromptEditor
        scopeKey={scopeKey}
        inputRef={inputRef}
        initialValue={draft}
        disabled={false}
        placeholder="Synthetic draft"
        onChange={onChange}
        onSelect={IGNORE_SELECTION}
        className="min-h-12 text-sm text-chat-foreground"
      />
    </div>
  )
}

function LongSession(): React.JSX.Element {
  const [session, setSession] = useState('alpha')
  const [items, setItems] = useState(() => journal('alpha'))
  const project = useMemo(
    () => createDesktopStructuredAgentSessionMessageProjection(),
    // Each synthetic session owns the same per-chat projection lifetime as the real surface.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [session]
  )
  const messages = useMemo(
    () => noteStreamedTextProjection(items, EMPTY, project(items, EMPTY, EMPTY)),
    [items, project]
  )
  const revise = () => {
    const last = items.at(-1)!
    const revision = last.revision + 1
    const next = items.slice()
    next[next.length - 1] = {
      ...last,
      revision,
      body: {
        kind: 'message',
        role: 'assistant',
        blocks: [
          {
            type: 'text',
            text: `Stream revision ${revision}: ${'synthetic response '.repeat(revision)}`
          }
        ]
      }
    }
    noteStreamedTextRevision(next, items)
    noteRevisedInPlace(next, items, [next.length - 1])
    setItems(next)
  }
  const switchSession = () => {
    const next = session === 'alpha' ? 'beta' : 'alpha'
    setSession(next)
    setItems(journal(next))
  }
  return (
    <div
      className="native-chat-appearance flex h-[700px] flex-col bg-chat-pane"
      data-session={session}
      data-revision={items.at(-1)?.revision}
    >
      <div className="flex items-center gap-2 border-b border-border p-2 text-xs text-chat-foreground-faint">
        <span>{ROW_COUNT} synthetic rows</span>
        <Button variant="outline" onClick={revise}>
          Stream one revision
        </Button>
        <Button variant="outline" onClick={switchSession}>
          Switch synthetic session
        </Button>
      </div>
      <Profiler id="transcript" onRender={recordCommit}>
        <NativeChatMessageList
          session={{
            messages,
            agent: 'codex',
            sessionId: session,
            status: 'ready',
            readPhase: 'ready',
            hasMore: false,
            loadingEarlier: false,
            olderHistoryGeneration: 0,
            loadEarlier: NO_OLDER_HISTORY
          }}
          journalItems={items}
          journalSubmissions={EMPTY}
          isWorking={false}
          expandSignal={false}
        />
      </Profiler>
      <Profiler id="composer" onRender={recordCommit}>
        <Composer key={session} session={session} />
      </Profiler>
    </div>
  )
}

export const longSession = defineFixture({
  width: 960,
  store: { workspaceSessionReady: true },
  render: () => <LongSession />
})
