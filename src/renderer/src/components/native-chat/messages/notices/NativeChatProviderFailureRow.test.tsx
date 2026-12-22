// @vitest-environment happy-dom
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { useMemo } from 'react'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { i18n } from '@/i18n/i18n'
import type { NativeChatTextBlock } from '../../../../../../shared/native-chat/native-chat-types'
import { NativeChatNoticeRow } from './NativeChatNoticeRow'
import { NativeChatFailureActionsContext } from './native-chat-failure-actions-context'
import { parseNativeChatProviderFailure } from './native-chat-provider-failure-view'

const zhCatalog = JSON.parse(
  readFileSync(join(process.cwd(), 'src/renderer/src/i18n/locales/zh.json'), 'utf8')
)

const writeClipboardText = vi.fn()

beforeAll(async () => {
  i18n.addResourceBundle('zh', 'translation', zhCatalog, false, true)
  await i18n.changeLanguage('zh')
})

afterAll(async () => {
  i18n.removeResourceBundle('zh', 'translation')
  await i18n.changeLanguage('en')
})

afterEach(() => {
  cleanup()
  writeClipboardText.mockReset().mockResolvedValue(undefined)
  Object.assign(window, { api: { ui: { writeClipboardText } } })
  vi.restoreAllMocks()
})

function quotaFailureBlock(): NativeChatTextBlock {
  return {
    type: 'text',
    tone: 'error',
    text: "Codex couldn't finish this response.",
    failure: {
      kind: 'providerResponseFailed',
      detail: {
        audience: 'person',
        text: 'Failed to authenticate. API Error: 403 Insufficient user quota, 剩余额度 ¥-0.0686, request id: req_123, url: https://api.example.com/v1/messages, cf-ray: 8f00-SJC'
      }
    },
    providerFrame: {
      provider: 'codex',
      kind: 'notification:error',
      payload: { head: '{"status":403}', byteLength: 13, digest: 'digest', truncated: false }
    },
    providerRetry: {
      count: 5,
      attempts: [
        { attempt: 4, maxRetries: 5, status: 429, error: 'rate_limit' },
        { attempt: 5, maxRetries: 5, status: 429, error: 'rate_limit' }
      ]
    }
  }
}

function FailureActionsScope({
  retry,
  switchAccountOrModel,
  children
}: {
  retry: () => void
  switchAccountOrModel: () => void
  children: React.ReactNode
}): React.JSX.Element {
  const value = useMemo(() => ({ retry, switchAccountOrModel }), [retry, switchAccountOrModel])
  return (
    <NativeChatFailureActionsContext.Provider value={value}>
      {children}
    </NativeChatFailureActionsContext.Provider>
  )
}

function renderFailure(
  block: NativeChatTextBlock,
  actions: { retry?: () => void; switchAccountOrModel?: () => void } = {}
) {
  const retry = actions.retry ?? vi.fn()
  const switchAccountOrModel = actions.switchAccountOrModel ?? vi.fn()
  render(
    <FailureActionsScope retry={retry} switchAccountOrModel={switchAccountOrModel}>
      <NativeChatNoticeRow agentName="Codex" block={block} />
    </FailureActionsScope>
  )
  return { retry, switchAccountOrModel }
}

describe('parseNativeChatProviderFailure', () => {
  it.each([
    [
      'quota',
      {
        detail:
          'Failed to authenticate. API Error: 403 Insufficient user quota, 剩余额度 ¥-0.0686, request id: req_123'
      },
      { kind: 'quota', status: 403, remainingQuota: '¥-0.0686', requestId: 'req_123' }
    ],
    [
      'rate limit',
      {
        detail: 'HTTP 429 Too Many Requests: rate limit exceeded',
        frameHead: '{"cf-ray":"8f00-SJC"}'
      },
      { kind: 'rate-limit', status: 429, cfRay: '8f00-SJC' }
    ],
    [
      'auth',
      { detail: 'API Error: 401 Invalid API key, token expired' },
      { kind: 'auth', status: 401 }
    ],
    [
      'network',
      { detail: 'fetch failed: socket hang up (ETIMEDOUT)' },
      { kind: 'network', status: null }
    ],
    [
      'unknown fallback',
      { detail: 'Something unexpected happened' },
      { kind: 'unknown', status: null, remainingQuota: null, requestId: null, cfRay: null }
    ]
  ] as const)('refines %s errors for a person', (_, input, expected) => {
    const parsed = parseNativeChatProviderFailure({ ...input, agentName: 'Codex' })
    expect(parsed).toMatchObject(expected)
    expect(parsed.provider).toBe('Codex')
  })

  it('extracts URL and full raw error text', () => {
    const raw =
      'unexpected status 403 Forbidden, url: https://api.example.com/v1/messages, cf-ray: 8f00-SJC'
    const parsed = parseNativeChatProviderFailure({ detail: raw, agentName: 'Codex' })
    expect(parsed.url).toBe('https://api.example.com/v1/messages')
    expect(parsed.cfRay).toBe('8f00-SJC')
    expect(parsed.rawText).toBe(raw)
  })
})

describe('NativeChatProviderFailureRow', () => {
  it('renders a borderless final failure with plain title, inline metadata and actions', () => {
    renderFailure(quotaFailureBlock())
    const root = document.querySelector('[data-native-chat-provider-failure="quota"]')
    expect(root).toBeTruthy()
    expect(root?.className).not.toMatch(/\bborder\b|\brounded-|\bshadow-|\bbg-card\b/)
    expect(screen.getByText('Codex 额度不足，未能完成此次回复。')).toBeTruthy()
    expect(screen.getByText('剩余额度 ¥-0.0686 · 已自动重试 5 次')).toBeTruthy()
    expect(screen.getByRole('button', { name: '重试' })).toBeTruthy()
    expect(screen.getByRole('button', { name: '切换账号' })).toBeTruthy()
    expect(screen.getByRole('button', { name: '换模型' })).toBeTruthy()
    expect(screen.getByRole('button', { name: '查看技术详情 (HTTP 403)' })).toBeTruthy()
  })

  it('expands technical details with diagnostics and copies them', async () => {
    renderFailure(quotaFailureBlock())
    fireEvent.click(screen.getByRole('button', { name: '查看技术详情 (HTTP 403)' }))
    const details = document.querySelector('[data-native-chat-provider-details]')
    expect(details?.textContent).toContain('HTTP 403')
    expect(details?.textContent).toContain('请求 ID: req_123')
    expect(details?.textContent).toContain('URL: https://api.example.com/v1/messages')
    expect(details?.textContent).toContain('CF-Ray: 8f00-SJC')
    expect(details?.textContent).toContain('Insufficient user quota')
    expect(details?.textContent).toContain('第 5/5 次')

    fireEvent.click(screen.getByRole('button', { name: '复制诊断' }))
    await waitFor(() => expect(screen.getByRole('button', { name: '已复制' })).toBeTruthy())
    expect(writeClipboardText).toHaveBeenCalledTimes(1)
    const copied = writeClipboardText.mock.calls[0]?.[0] as string
    expect(copied).toContain('Insufficient user quota')
    expect(copied).toContain('请求 ID: req_123')
    expect(copied).toContain('URL: https://api.example.com/v1/messages')
    expect(copied).toContain('CF-Ray: 8f00-SJC')
  })

  it('opens quick-switch popover on accounts or models tab and wires retry', async () => {
    const { retry } = renderFailure(quotaFailureBlock())
    fireEvent.click(screen.getByRole('button', { name: '切换账号' }))
    await waitFor(() => {
      const accountsTab = screen.getByRole('tab', { name: '切换账号' })
      expect(accountsTab.getAttribute('aria-selected')).toBe('true')
    })

    fireEvent.click(screen.getByRole('button', { name: '关闭' }))
    fireEvent.click(screen.getByRole('button', { name: '换模型' }))
    await waitFor(() => {
      const modelsTab = screen.getByRole('tab', { name: '换其他模型' })
      expect(modelsTab.getAttribute('aria-selected')).toBe('true')
    })

    fireEvent.click(screen.getByRole('button', { name: '重试' }))
    expect(retry).toHaveBeenCalledTimes(1)
  })

  it('wires legacy switchAccountOrModel for non-quota failures', () => {
    const { switchAccountOrModel } = renderFailure({
      type: 'text',
      tone: 'error',
      text: "Codex couldn't finish this response.",
      failure: {
        kind: 'providerResponseFailed',
        detail: { audience: 'person', text: 'API Error: 401 token expired' }
      }
    })
    fireEvent.click(screen.getByRole('button', { name: '切换账号 / 模型' }))
    expect(switchAccountOrModel).toHaveBeenCalledTimes(1)
  })

  it.each([
    ['HTTP 429 rate limit exceeded', 'Codex 请求触发限流，暂时无法继续。'],
    ['API Error: 401 token expired', 'Codex 登录态已失效，需要重新授权。'],
    ['网络连接超时', 'Codex 网络连接中断，未能完成此次回复。'],
    ['Something unexpected happened', 'Codex 未能完成此次回复。']
  ])('renders a person-readable title for %s', (detail, title) => {
    renderFailure({
      type: 'text',
      tone: 'error',
      text: "Codex couldn't finish this response.",
      failure: {
        kind: 'providerResponseFailed',
        detail: { audience: 'person', text: detail }
      }
    })
    expect(screen.getByText(title)).toBeTruthy()
  })
})

describe('NativeChatRetryNoticeRow', () => {
  it('renders a borderless single-line retry status with a smooth spinner', () => {
    render(
      <NativeChatNoticeRow
        agentName="Codex"
        block={{
          type: 'text',
          tone: 'warning',
          text: 'Codex hit a temporary problem and is retrying. Retry 3 of 5.',
          failure: {
            kind: 'providerRetrying',
            retry: { attempt: 3, maxRetries: 5, status: 429, error: 'rate_limit' }
          }
        }}
      />
    )
    const row = document.querySelector('[data-native-chat-retry-row]')
    expect(row?.textContent).toBe('正在重连 Codex（第 3/5 次）…')
    expect(row?.className).not.toMatch(/\bborder\b|\brounded-|\bshadow-|\bbg-card\b/)
    expect(row?.querySelector('.animate-spin')).toBeTruthy()
  })

  it('falls back to the provider name when no retry count is reported', () => {
    render(
      <NativeChatNoticeRow
        agentName="Claude"
        block={{
          type: 'text',
          tone: 'warning',
          text: 'Claude hit a temporary problem and is retrying.',
          failure: { kind: 'providerRetrying' }
        }}
      />
    )
    expect(screen.getByText('正在重连 Claude…')).toBeTruthy()
  })
})
