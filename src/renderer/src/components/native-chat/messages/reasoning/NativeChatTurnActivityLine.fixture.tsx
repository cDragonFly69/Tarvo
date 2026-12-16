import { NativeChatAgentContext } from '../../native-chat-agent-context'
import { useState } from 'react'
import { defineFixture } from '@/component-fixtures/component-fixture'
import { Button } from '@/components/ui/button'
import { LoadingSpinner } from '@/components/ui/LoadingSpinner'
import type { NativeChatLiveLine } from '../../../../../../shared/native-chat/transcript/row-content/native-chat-live-line'
import { NativeChatTurnActivityLine } from './NativeChatTurnActivityLine'
import '../../appearance/native-chat-appearance.css'

const waiting: NativeChatLiveLine = {
  thinking: false,
  stopping: false,
  activityText: null,
  reasoning: null
}

const thinking: NativeChatLiveLine = {
  ...waiting,
  thinking: true,
  reasoning: {
    message: {
      id: 'fixture-thought',
      role: 'reasoning',
      source: 'transcript',
      blocks: [],
      state: 'running',
      timestamp: 1,
      journalRevision: 1
    },
    markdown: 'Checking the supplied files before answering.\n\nOnly the active paragraph grows.'
  }
}

function ActivityFixture({ baseline = false }: { baseline?: boolean }): React.JSX.Element {
  const [line, setLine] = useState<NativeChatLiveLine | null>(waiting)
  return (
    <div className="native-chat-appearance space-y-6 p-6">
      <div data-activity-preview="" className="min-h-6">
        {baseline ? (
          <div className="flex min-h-6 items-center gap-1.5 text-sm leading-relaxed text-chat-foreground-faint">
            <LoadingSpinner className="size-4 shrink-0" />
            <span className="text-chat-foreground">Working…</span>
          </div>
        ) : line ? (
          <NativeChatTurnActivityLine line={line} />
        ) : (
          <p className="text-sm text-chat-foreground">Reply complete.</p>
        )}
      </div>
      <div className="flex flex-wrap gap-2" data-fixture-controls="">
        <Button size="sm" variant="outline" onClick={() => setLine(waiting)}>
          Wait
        </Button>
        <Button size="sm" variant="outline" onClick={() => setLine(thinking)}>
          Think
        </Button>
        <Button
          size="sm"
          variant="outline"
          onClick={() => setLine({ ...waiting, activityText: 'Reading the project files' })}
        >
          Activity
        </Button>
        <Button
          size="sm"
          variant="outline"
          onClick={() =>
            setLine({ ...waiting, stopping: true, activityText: 'Reading the project files' })
          }
        >
          Stop
        </Button>
        <Button size="sm" variant="outline" onClick={() => setLine(null)}>
          Finish
        </Button>
      </div>
    </div>
  )
}

export const interactive = defineFixture({ width: 560, render: () => <ActivityFixture /> })
export const narrow = defineFixture({ ...interactive, width: 280 })
export const spinnerBaseline = defineFixture({
  width: 560,
  render: () => <ActivityFixture baseline />
})

export const providers = defineFixture({
  width: 460,
  render: () => (
    <div className="native-chat-appearance bg-background p-6">
      {(['gemini', 'codex', 'grok', 'claude'] as const).map((agent, i) => (
        <div key={agent} className="flex items-center gap-4 py-3">
          <span className="w-24 text-sm font-medium">
            {['Gemini', 'ChatGPT', 'Grok', 'Claude'][i]}
          </span>
          <NativeChatAgentContext value={agent}>
            <NativeChatTurnActivityLine line={{ ...waiting, thinking: true }} />
          </NativeChatAgentContext>
        </div>
      ))}
    </div>
  ),
  interact: async () => {
    await new Promise((resolve) => setTimeout(resolve, 2900))
  }
})
