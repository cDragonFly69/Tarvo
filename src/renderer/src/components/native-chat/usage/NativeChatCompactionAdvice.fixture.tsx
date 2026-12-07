import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { defineFixture } from '@/component-fixtures/component-fixture'
import { getDefaultSettings } from '../../../../../shared/tavro-profiles/constants'
import type { AgentJournalRenderItem } from '../../../../../shared/agent-session/journal/agent-session-journal-types'
import type { StructuredAgentContextUsage } from '../../../../../shared/agent-session/conversation-context/structured-agent-session-context-usage'
import { NativeChatComposerNotices } from '../composer/controls/NativeChatComposerNotices'
import { useNativeChatCompactionAdvice } from './use-native-chat-compaction-advice'

type Controller = Parameters<typeof useNativeChatCompactionAdvice>[0]['controller']
type Outcome = Awaited<ReturnType<Controller['runConversationCommand']>>
type Scenario = {
  session: string
  epoch: string
  model: string
  remote: string | null
  available: boolean
  instructions: boolean
  mounted: boolean
  usage: StructuredAgentContextUsage | null
  previousTokens: number | null
  compactedAt: number | null
}
type Request = { command: string; instructions?: string }

declare global {
  // oxlint-disable-next-line typescript/consistent-type-definitions -- Window requires declaration merging.
  interface Window {
    __tavroCompactionFixture?: {
      patch: (value: Partial<Scenario>) => void
      settle: (outcome: Outcome) => void
      requests: Request[]
      action: (() => void) | undefined
    }
  }
}

const measured: StructuredAgentContextUsage = {
  usedTokens: 150_000,
  windowTokens: 200_000,
  autoCompactAtTokens: 180_000,
  percentage: 75,
  capturedAt: 20,
  estimated: false,
  categories: []
}

function previousTurn(tokens: number): AgentJournalRenderItem {
  return {
    itemId: 'earlier-turn',
    sequence: 10,
    revision: 1,
    observedAt: 10,
    body: {
      kind: 'turn',
      turnId: 'earlier-turn',
      state: 'completed',
      contextUsage: {
        used: {
          kind: 'report',
          model: 'fixture-model',
          capturedAt: 10,
          usedTokens: tokens,
          windowTokens: 200_000,
          percentage: Math.round(tokens / 2000),
          categories: []
        }
      }
    }
  }
}

function Advice({
  scenario,
  send
}: {
  scenario: Scenario
  send: Controller['runConversationCommand']
}): React.JSX.Element {
  const notice = useNativeChatCompactionAdvice({
    sessionId: scenario.session,
    target: scenario.remote
      ? { kind: 'environment', environmentId: scenario.remote }
      : { kind: 'local' },
    available: scenario.available,
    controller: {
      epoch: scenario.epoch,
      contextFloor: undefined,
      contextUsage: scenario.usage,
      journalItems: [
        ...(scenario.previousTokens === null ? [] : [previousTurn(scenario.previousTokens)]),
        ...(scenario.compactedAt === null
          ? []
          : [
              {
                itemId: 'compacted',
                sequence: 35,
                revision: 1,
                observedAt: scenario.compactedAt,
                body: {
                  kind: 'status' as const,
                  text: 'Context compacted',
                  presentation: 'compaction' as const
                }
              }
            ])
      ],
      compactInstructions: scenario.instructions,
      optionSnapshot: [
        {
          id: 'model',
          label: 'Model',
          category: 'model',
          transport: 'agent-session',
          settable: true,
          valueSource: 'applied',
          kind: {
            type: 'select',
            currentValue: scenario.model,
            choices: [{ value: scenario.model, label: scenario.model }]
          }
        }
      ],
      runConversationCommand: send
    }
  })
  useEffect(() => {
    if (window.__tavroCompactionFixture) {
      window.__tavroCompactionFixture.action = notice?.action?.onClick
    }
  }, [notice])
  return <NativeChatComposerNotices notices={notice ? [notice] : []} />
}

function Preview(): React.JSX.Element {
  const [scenario, setScenario] = useState<Scenario>({
    session: 'fixture-session',
    epoch: 'fixture-epoch',
    model: 'fixture-model',
    remote: null,
    available: true,
    instructions: true,
    mounted: true,
    usage: measured,
    previousTokens: null,
    compactedAt: null
  })
  const request = useRef<((outcome: Outcome) => void) | null>(null)
  const requests = useRef<Request[]>([])
  useLayoutEffect(() => {
    window.__tavroCompactionFixture = {
      patch: (value) => setScenario((current) => ({ ...current, ...value })),
      settle: (outcome) => {
        request.current?.(outcome)
        request.current = null
      },
      requests: requests.current,
      action: undefined
    }
    return () => {
      delete window.__tavroCompactionFixture
    }
  }, [])
  return (
    <div className="space-y-3 bg-background p-4 text-foreground">
      <p className="text-sm">上下文压缩建议</p>
      {scenario.mounted ? (
        <Advice
          scenario={scenario}
          send={(command, instructions) => {
            requests.current.push({ command, instructions })
            return new Promise<Outcome>((resolve) => {
              request.current = resolve
            })
          }}
        />
      ) : null}
      <div className="rounded-xl border border-border bg-card p-3 text-sm text-muted-foreground">
        随心输入，@ 引用文件，/ 使用命令
      </div>
    </div>
  )
}

export const interactive = defineFixture({
  width: 720,
  store: { settings: { ...getDefaultSettings('/fixture'), uiLanguage: 'zh' } },
  render: () => <Preview />
})
