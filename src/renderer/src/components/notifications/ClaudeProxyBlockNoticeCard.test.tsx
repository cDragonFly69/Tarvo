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
  blockedRequestCount: 2,
  blockedCount: 2,
  recentBlockedRequests: [
    {
      id: 'blk-2',
      timestamp: 1_700_000_005_000,
      host: 'api.anthropic.com',
      port: 443,
      kind: 'connect',
      method: 'CONNECT',
      reasonCode: 'proxy-stalled',
      reasonMessage: '代理长时间无数据返回',
      proxyUrl: 'http://127.0.0.1:7890'
    },
    {
      id: 'blk-1',
      timestamp: 1_700_000_001_000,
      host: 'claude.ai',
      port: 443,
      kind: 'tunnel_cut',
      reasonCode: 'proxy-stalled',
      reasonMessage: '代理长时间无数据返回',
      proxyUrl: 'http://127.0.0.1:7890'
    }
  ]
}

const EMPTY_BLOCKED_STATE: ClaudeProxyGuardState = {
  blocked: true,
  reason: 'proxy-unreachable',
  proxyEndpoint: 'http://127.0.0.1:7890',
  blockedAt: 1_700_000_000_000,
  recoveredAt: null,
  blockedRequestCount: 1,
  blockedCount: 0,
  recentBlockedRequests: []
}

const HEALTHY_STATE: ClaudeProxyGuardState = {
  blocked: false,
  reason: null,
  proxyEndpoint: 'http://127.0.0.1:7890',
  blockedAt: null,
  recoveredAt: 1_700_000_010_000,
  blockedRequestCount: 0,
  blockedCount: 0,
  recentBlockedRequests: []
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

  it('opens blocked details dialog, renders items without jargon, clears log, and closes via × and Esc', async () => {
    const clearSpy = vi.fn().mockResolvedValue(EMPTY_BLOCKED_STATE)
    const recheckSpy = vi.fn().mockResolvedValue(BLOCKED_STATE)
    const api: ClaudeProxyBlockNoticeApi = {
      getClaudeProxyGuardState: vi.fn().mockResolvedValue(BLOCKED_STATE),
      recheckClaudeProxyGuard: recheckSpy,
      clearClaudeProxyBlockedLog: clearSpy,
      onClaudeProxyGuardChange: vi.fn().mockReturnValue(() => {})
    }

    render(<ClaudeProxyBlockNoticeCard api={api} />)

    const detailsTrigger = (await waitFor(() => {
      const btn = document.querySelector('[data-claude-proxy-block-details]')
      if (!btn) {
        throw new Error('details trigger missing')
      }
      return btn
    })) as HTMLButtonElement
    expect(detailsTrigger.textContent).toContain('2')

    fireEvent.click(detailsTrigger)

    const dialog = await waitFor(() => {
      const el = document.querySelector('[data-claude-blocked-details-dialog]')
      if (!el) {
        throw new Error('details dialog missing')
      }
      return el
    })
    expect(dialog.textContent).toContain('api.anthropic.com:443')
    expect(dialog.textContent).toContain('claude.ai:443')
    expect(dialog.textContent).not.toMatch(/Kill-Switch|Seatbelt|StallGuard|CONNECT|ECONNREFUSED/i)

    // Clear log transitions to friendly empty state
    fireEvent.click(
      document.querySelector('[data-claude-blocked-details-clear]') as HTMLButtonElement
    )
    await waitFor(() => expect(clearSpy).toHaveBeenCalledTimes(1))
    await waitFor(() => expect(document.querySelector('[data-claude-blocked-empty]')).toBeTruthy())

    // Close via top-right × button
    fireEvent.click(
      document.querySelector('[data-claude-blocked-details-close]') as HTMLButtonElement
    )
    await waitFor(() =>
      expect(document.querySelector('[data-claude-blocked-details-dialog]')).toBeNull()
    )

    // Re-open and close via Esc without dismissing the underlying alert card
    fireEvent.click(
      document.querySelector('[data-claude-proxy-block-details]') as HTMLButtonElement
    )
    await waitFor(() =>
      expect(document.querySelector('[data-claude-blocked-details-dialog]')).toBeTruthy()
    )
    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' })
    await waitFor(() =>
      expect(document.querySelector('[data-claude-blocked-details-dialog]')).toBeNull()
    )
    expect(screen.getByRole('alert')).toBeTruthy()
  })
})
