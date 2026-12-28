// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { ClaudeProxyGuardState } from '../../../../shared/network/managed-network'
import {
  ClaudeProxyBlockNoticeCard,
  type ClaudeProxyBlockNoticeApi
} from './ClaudeProxyBlockNoticeCard'

const BLOCKED_STATE: ClaudeProxyGuardState = {
  blocked: true,
  reason: 'proxy-stalled',
  proxyEndpoint: 'http://127.0.0.1:7890',
  blockedAt: 1_700_000_000_000,
  recoveredAt: null,
  blockedRequestCount: 2
}

const HEALTHY_STATE: ClaudeProxyGuardState = {
  blocked: false,
  reason: null,
  proxyEndpoint: 'http://127.0.0.1:7890',
  blockedAt: null,
  recoveredAt: 1_700_000_010_000,
  blockedRequestCount: 0
}

afterEach(() => {
  cleanup()
})

describe('ClaudeProxyBlockNoticeCard', () => {
  it('renders plain-language Chinese copy without internal engineering jargon', async () => {
    const api: ClaudeProxyBlockNoticeApi = {
      getClaudeProxyGuardState: vi.fn().mockResolvedValue(BLOCKED_STATE),
      onClaudeProxyGuardChange: vi.fn().mockReturnValue(() => {})
    }
    render(<ClaudeProxyBlockNoticeCard api={api} />)

    const card = await screen.findByRole('alert')
    expect(card.textContent).toContain('已自动拦住 Claude 请求')
    expect(card.textContent).toContain(
      '代理已断开或无流量，已自动拦住 Claude 请求以保护您的网络与隐私；恢复代理后即可继续。'
    )
    expect(card.textContent).not.toMatch(/Kill-Switch|Seatbelt|Fail-Closed|出口漂移硬拦截|Wave/i)
  })

  it('supports dismissing via top-right close button, clicking outside, and pressing Esc', async () => {
    let listener: ((state: ClaudeProxyGuardState) => void) | undefined
    const emit = (state: ClaudeProxyGuardState): void => {
      listener?.(state)
    }
    const api: ClaudeProxyBlockNoticeApi = {
      getClaudeProxyGuardState: vi.fn().mockResolvedValue(BLOCKED_STATE),
      onClaudeProxyGuardChange: vi.fn((cb) => {
        listener = cb
        return () => {
          listener = undefined
        }
      })
    }

    render(
      <div>
        <button type="button" data-testid="outside-area">
          outside
        </button>
        <ClaudeProxyBlockNoticeCard api={api} />
      </div>
    )

    // 1. Dismiss via top-right × button.
    await screen.findByRole('alert')
    fireEvent.click(screen.getByLabelText('关闭'))
    await waitFor(() => expect(screen.queryByRole('alert')).toBeNull())

    // 2. New incident re-appears -> dismiss via Esc.
    emit({ ...BLOCKED_STATE, blockedAt: BLOCKED_STATE.blockedAt! + 5_000 })
    await screen.findByRole('alert')
    fireEvent.keyDown(window, { key: 'Escape' })
    await waitFor(() => expect(screen.queryByRole('alert')).toBeNull())

    // 3. New incident re-appears -> dismiss via click outside.
    emit({ ...BLOCKED_STATE, blockedAt: BLOCKED_STATE.blockedAt! + 10_000 })
    await screen.findByRole('alert')
    fireEvent.pointerDown(screen.getByTestId('outside-area'))
    await waitFor(() => expect(screen.queryByRole('alert')).toBeNull())

    // 4. Auto-hides when recovered.
    emit({ ...BLOCKED_STATE, blockedAt: BLOCKED_STATE.blockedAt! + 15_000 })
    await screen.findByRole('alert')
    emit(HEALTHY_STATE)
    await waitFor(() => expect(screen.queryByRole('alert')).toBeNull())
  })
})
