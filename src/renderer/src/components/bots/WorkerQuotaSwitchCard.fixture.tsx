import { createEmptyRateLimitState } from '../../../../shared/agent-usage/rate-limits/rate-limit-state-factory'
import type { BotWorkerQuotaFallbackBlock } from '../../../../shared/bots/bot-worker-quota-fallback'
import { getDefaultSettings } from '../../../../shared/tavro-profiles/constants'
import type { WorkerHandover } from '../../../../shared/workers/worker-handover'
import { defineFixture } from '../../component-fixtures/component-fixture'
import { BotWorkerQuotaFallbackCard } from './BotWorkerQuotaFallbackCard'
import { WorkerHandoverBanner } from './WorkerHandoverBanner'

const RESET = Date.now() + 95 * 60_000

const block: BotWorkerQuotaFallbackBlock = {
  id: 'quota:ctx_billing',
  dispatchId: 'ctx_billing',
  itemUid: 'uid-billing',
  itemNumber: 12,
  taskTitle: 'Fix billing retry loop',
  workerTitle: 'Fix billing retry loop',
  itemTitle: 'Ship billing fix',
  agent: 'codex',
  providerLabel: 'Work account',
  model: 'gpt-5.5',
  effort: 'high',
  reasonKind: 'quota-exceeded',
  reasonDetail: 'Individual quota reached',
  resetsAt: RESET,
  autoContinue: false
}

const codexProviders = [
  {
    id: `ccs-${'a'.repeat(64)}`,
    name: 'Work account',
    current: true,
    authentication: 'api' as const,
    subscription: true as const,
    models: [{ id: 'gpt-5.5', label: 'GPT-5.5', reasoningLevels: ['low', 'medium', 'high'] }]
  },
  {
    id: 'account:backup',
    name: 'Backup account',
    current: false,
    authentication: 'official' as const,
    subscription: true as const,
    models: [
      { id: 'gpt-5.5', label: 'GPT-5.5', reasoningLevels: ['low', 'medium', 'high'] },
      { id: 'gpt-5.4', label: 'GPT-5.4', reasoningLevels: ['low', 'medium', 'high'] }
    ]
  },
  {
    id: `ccs-${'b'.repeat(64)}`,
    name: 'API relay',
    current: false,
    authentication: 'api' as const,
    models: [
      { id: 'gpt-5.5', label: 'GPT-5.5', reasoningLevels: ['low', 'high'] },
      { id: 'gpt-5.4-mini', label: 'GPT-5.4 mini', reasoningLevels: ['low', 'high'] }
    ]
  }
]

const claudeAccounts = [
  {
    id: 'account:team',
    name: 'Team account',
    current: true,
    authentication: 'official' as const,
    subscription: true as const,
    models: [
      {
        id: 'claude-opus-5-5',
        label: 'Claude Opus 5.5',
        reasoningLevels: ['low', 'medium', 'high']
      }
    ]
  }
]

const rateLimits = createEmptyRateLimitState({
  inactiveCodexAccounts: [
    {
      accountId: 'backup',
      updatedAt: 1,
      isFetching: false,
      rateLimits: {
        provider: 'codex',
        session: {
          usedPercent: 25,
          windowMinutes: 300,
          resetsAt: RESET,
          resetDescription: null
        },
        weekly: {
          usedPercent: 40,
          windowMinutes: 10_080,
          resetsAt: RESET,
          resetDescription: null
        },
        updatedAt: 1,
        error: null,
        status: 'ok'
      }
    }
  ],
  inactiveClaudeAccounts: [
    {
      accountId: 'team',
      updatedAt: 1,
      isFetching: false,
      rateLimits: {
        provider: 'claude',
        session: { usedPercent: 12, windowMinutes: 300, resetsAt: RESET, resetDescription: null },
        weekly: {
          usedPercent: 30,
          windowMinutes: 10_080,
          resetsAt: RESET,
          resetDescription: null
        },
        updatedAt: 1,
        error: null,
        status: 'ok'
      }
    }
  ]
})

const settings = {
  ...getDefaultSettings('/home/fixture'),
  workerQuotaSwitchPolicy: 'smart' as const,
  uiLanguage: 'zh' as const
}

function setup(): void {
  Reflect.set(window.api, 'ccSwitch', {
    list: async (app: string) =>
      app === 'codex' ? codexProviders : app === 'claude' ? claudeAccounts : [],
    accounts: async () => [],
    models: async () => [],
    officialModels: async () => ({ models: [], error: null, nextCheckAt: 0 }),
    selection: async () => ({ route: null, canChange: false }),
    select: async () => ({ route: null, canChange: false })
  })
}

function CardScene(): React.JSX.Element {
  return (
    <div className="w-full bg-background p-4 text-foreground">
      <BotWorkerQuotaFallbackCard
        block={block}
        className="mx-0"
        onConfirm={async () => {}}
        onWait={async () => {}}
        onStop={async () => {}}
        onDismiss={() => {}}
      />
    </div>
  )
}

async function settleChinese(): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 600))
}

export const cardDefault = defineFixture({
  width: 620,
  store: { settings, rateLimits },
  setup,
  interact: settleChinese,
  render: () => <CardScene />
})

export const cardExpanded = defineFixture({
  width: 620,
  store: { settings, rateLimits },
  setup,
  render: () => <CardScene />,
  interact: async (frame) => {
    await settleChinese()
    frame.querySelector<HTMLElement>('[data-quota-free-toggle]')?.click()
    await new Promise((resolve) => setTimeout(resolve, 60))
  }
})

export const cardConfirmed = defineFixture({
  width: 620,
  store: { settings, rateLimits },
  setup,
  render: () => <CardScene />,
  interact: async (frame) => {
    await settleChinese()
    frame.querySelector<HTMLElement>('[data-quota-quick-candidate]')?.click()
    await new Promise((resolve) => setTimeout(resolve, 600))
  }
})

const handover: WorkerHandover = {
  handedOverTo: {
    dispatchId: 'ctx_backup',
    sessionId: 'chat-backup',
    title: 'Fix billing retry loop',
    agent: 'codex',
    providerLabel: 'Backup account',
    model: 'gpt-5.5',
    effort: 'high',
    worktreeId: 'wt-billing'
  },
  reason: 'quota-paused',
  at: RESET
}

export const handoverBanner = defineFixture({
  width: 560,
  store: { settings },
  setup,
  interact: settleChinese,
  render: () => (
    <div className="flex w-full flex-col gap-2 rounded-xl border border-border bg-background p-4 text-xs text-foreground">
      <span className="text-2xs font-medium text-muted-foreground">
        Old worker (converged) · Codex · Work account
      </span>
      <WorkerHandoverBanner handover={handover} onOpen={() => {}} className="w-auto" />
      <span className="pt-1 text-2xs text-muted-foreground">
        Replacement session · Backup account · GPT-5.5 · high · running
      </span>
    </div>
  )
})
