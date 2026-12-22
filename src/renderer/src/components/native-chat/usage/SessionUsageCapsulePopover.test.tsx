// @vitest-environment happy-dom

import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { TooltipProvider } from '@/components/ui/tooltip'
import { resetCustomModelPricing } from '../../../../../shared/agent-usage/session-pricing/custom-model-pricing-storage'
import type { AgentJournalRenderItem } from '../../../../../shared/agent-session/journal/agent-session-journal-types'
import { OPEN_T3_USAGE_MODAL_EVENT } from '../../stats/t3-code/T3UsageModal'
import type { NativeChatTurnTelemetry } from './native-chat-turn-telemetry'

const workspace = vi.hoisted(() => ({
  value: {
    worktreeId: 'worktree-1',
    repoId: 'repo-1',
    hostId: 'local' as const,
    machine: 'Local Mac',
    kind: 'main' as const,
    path: '/srv/Tavro',
    branch: 'main',
    head: 'abcdef1234567890'
  }
}))

vi.mock('../composer/controls/native-chat-composer-workspace', () => ({
  createNativeChatComposerWorkspaceSelector: () => () => workspace.value
}))

vi.mock('../slack-mirror/NativeChatSlackMirrorItem', () => ({
  NativeChatSlackMirrorItem: () => null
}))

vi.mock('../antigravity-auth/NativeChatAntigravityAuthChip', () => ({
  NativeChatAntigravityAuthChip: () => null
}))

import { NativeChatComposerWorkspace } from '../composer/controls/NativeChatComposerWorkspace'

function makeTurn(params: {
  turnId: string
  sequence: number
  model: string
  inputTokens: number
  cacheReadInputTokens: number
  outputTokens: number
  durationMs?: number
}): AgentJournalRenderItem {
  return {
    itemId: `item-${params.turnId}`,
    sequence: params.sequence,
    revision: 1,
    observedAt: params.sequence * 1000,
    body: {
      kind: 'turn',
      turnId: params.turnId,
      state: 'completed',
      ...(params.durationMs !== undefined ? { durationMs: params.durationMs } : {}),
      tokenUsage: {
        scope: 'turn',
        model: params.model,
        tokens: {
          inputTokens: params.inputTokens,
          cacheCreationInputTokens: 0,
          cacheReadInputTokens: params.cacheReadInputTokens,
          outputTokens: params.outputTokens
        }
      }
    }
  }
}

const defaultTelemetry: NativeChatTurnTelemetry = {
  cacheReadTokens: 900_000,
  cacheHitPercent: 90,
  outputTokens: 10_000,
  durationMs: 10_000,
  tokensPerSecond: 1000
}

beforeEach(() => {
  resetCustomModelPricing()
  Object.assign(window, { api: { ui: { writeClipboardText: vi.fn() } } })
})

afterEach(() => {
  cleanup()
  resetCustomModelPricing()
})

describe('SessionUsageCapsulePopover', () => {
  it('opens from the footer cache badge, shows multi-model breakdown, and supports live custom pricing edits', () => {
    const journalItems: AgentJournalRenderItem[] = [
      makeTurn({
        turnId: 't1',
        sequence: 1,
        model: 'claude-sonnet-4-5',
        inputTokens: 100_000,
        cacheReadInputTokens: 900_000,
        outputTokens: 10_000,
        durationMs: 10_000
      }),
      makeTurn({
        turnId: 't2',
        sequence: 2,
        model: 'my-private-model',
        inputTokens: 1_000_000,
        cacheReadInputTokens: 0,
        outputTokens: 0
      })
    ]

    render(
      <TooltipProvider delayDuration={0}>
        <NativeChatComposerWorkspace
          terminalTabId="tab-1"
          structuredTransport={{
            worktreeId: 'worktree-1',
            runtimeEnvironmentId: null,
            turnTelemetry: defaultTelemetry,
            journalItems
          }}
        />
      </TooltipProvider>
    )

    const trigger = document.querySelector<HTMLElement>('[data-composer-turn-telemetry]')!
    expect(trigger).not.toBeNull()
    fireEvent.click(trigger)

    const popover = document.querySelector('[data-session-usage-popover]')
    expect(popover).not.toBeNull()
    expect(screen.getByText('Session usage')).toBeTruthy()
    expect(screen.getByText('2 turns')).toBeTruthy()
    expect(screen.getByText('1000 tok/s')).toBeTruthy()
    // claude-sonnet-4-5 = $0.72 (shown in both total card and model row), my-private-model = Unpriced
    expect(screen.getAllByText('$0.72')).toHaveLength(2)
    expect(screen.getByText('Unpriced')).toBeTruthy()

    // Switch to custom pricing view and set rate for my-private-model ($2/1M input)
    fireEvent.click(screen.getByRole('button', { name: 'Custom pricing' }))
    expect(document.querySelector('[data-model-pricing-editor]')).not.toBeNull()

    // Quick-fill using the session model chip
    fireEvent.click(screen.getByRole('button', { name: 'my-private-model' }))
    fireEvent.change(screen.getByLabelText('Input ($/1M)'), { target: { value: '2' } })
    fireEvent.change(screen.getByLabelText('Cached ($/1M)'), { target: { value: '0.2' } })
    fireEvent.change(screen.getByLabelText('Output ($/1M)'), { target: { value: '6' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save rate' }))

    expect(document.querySelector('[data-custom-pricing-row="my-private-model"]')).not.toBeNull()

    // Return to session usage view: total cost should immediately update to $0.72 + $2.00 = $2.72
    fireEvent.click(screen.getByRole('button', { name: 'Back to session usage' }))
    expect(screen.getByText('$2.72')).toBeTruthy()
    expect(screen.getByText('Custom')).toBeTruthy()
    expect(screen.queryByText('Unpriced')).toBeNull()

    // Reset defaults from custom pricing view
    fireEvent.click(screen.getByRole('button', { name: 'Custom pricing' }))
    fireEvent.click(screen.getByRole('button', { name: 'Reset defaults' }))
    fireEvent.click(screen.getByRole('button', { name: 'Back to session usage' }))
    expect(screen.getByText('Unpriced')).toBeTruthy()
  })

  it('hides output speed when duration is missing and dispatches global breakdown event', () => {
    const onOpenModal = vi.fn()
    window.addEventListener(OPEN_T3_USAGE_MODAL_EVENT, onOpenModal)

    const journalItems: AgentJournalRenderItem[] = [
      makeTurn({
        turnId: 't1',
        sequence: 1,
        model: 'deepseek-chat',
        inputTokens: 100_000,
        cacheReadInputTokens: 0,
        outputTokens: 5_000
      })
    ]

    render(
      <TooltipProvider delayDuration={0}>
        <NativeChatComposerWorkspace
          terminalTabId="tab-1"
          structuredTransport={{
            worktreeId: 'worktree-1',
            runtimeEnvironmentId: null,
            turnTelemetry: {
              cacheReadTokens: 0,
              cacheHitPercent: 0,
              outputTokens: 5_000,
              durationMs: null,
              tokensPerSecond: null
            },
            journalItems
          }}
        />
      </TooltipProvider>
    )

    fireEvent.click(document.querySelector<HTMLElement>('[data-composer-turn-telemetry]')!)
    expect(screen.queryByText('Output speed')).toBeNull()
    expect(screen.queryByText(/tok\/s/)).toBeNull()

    act(() => {
      fireEvent.click(screen.getByRole('button', { name: 'Global breakdown' }))
    })
    expect(onOpenModal).toHaveBeenCalledTimes(1)
    const event = onOpenModal.mock.calls[0]?.[0] as CustomEvent<{ tab?: string }>
    expect(event.detail?.tab).toBe('breakdown')

    window.removeEventListener(OPEN_T3_USAGE_MODAL_EVENT, onOpenModal)
  })
})
