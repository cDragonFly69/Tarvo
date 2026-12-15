// @vitest-environment happy-dom
import { cleanup, render } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { TooltipProvider } from '@/components/ui/tooltip'
import { BotActivityIndicator, resolveBotRowStatusMark } from './BotActivityIndicator'

vi.mock('react-i18next', () => ({
  initReactI18next: { type: '3rdParty', init: () => {} },
  useTranslation: () => ({ t: (_k: string, d?: string) => d ?? _k })
}))

vi.mock('@/i18n/use-translate', () => ({
  useTranslate: () => (_k: string, d?: string, opts?: Record<string, unknown>) => {
    if (!d) {
      return _k
    }
    return d.replace(/\{\{(\w+)\}\}/g, (_, key) => String(opts?.[key] ?? ''))
  }
}))

function renderIndicator(props: React.ComponentProps<typeof BotActivityIndicator>) {
  return render(
    <TooltipProvider>
      <BotActivityIndicator {...props} />
    </TooltipProvider>
  )
}

const idle = {
  ownStatus: 'inactive' as const,
  attention: false,
  unread: false,
  activeWorkerCount: 0
}

describe('BotActivityIndicator', () => {
  afterEach(() => {
    cleanup()
  })

  it('shows a blue spinner when the bot itself is working', () => {
    const { container } = renderIndicator({ ...idle, ownStatus: 'working' })
    const spinner = container.querySelector('[data-bot-activity-spinner]')
    expect(spinner).not.toBeNull()
    expect(spinner?.getAttribute('title')).toBeNull()
    expect(spinner?.getAttribute('aria-label')).toBe('Bot 正在工作中')
    expect(spinner?.querySelector('svg')?.getAttribute('class')).toContain('animate-spin')
    expect(container.querySelector('[data-bot-worker-badge]')).toBeNull()
    expect(container.querySelector('[data-sidebar-bot-status-dot]')).toBeNull()
  })

  it('treats monitoring as the bot being in progress', () => {
    expect(resolveBotRowStatusMark({ ...idle, ownStatus: 'monitoring' })).toBe('working')
  })

  it('shows an amber 3x3 grid and count when worker conversations are running', () => {
    const { container } = renderIndicator({ ...idle, activeWorkerCount: 3 })
    const badge = container.querySelector('[data-bot-worker-badge]')
    expect(badge).not.toBeNull()
    expect(badge?.getAttribute('title')).toBeNull()
    expect(badge?.getAttribute('aria-label')).toBe('3 个工作对话运行中')
    expect(badge?.querySelector('[data-bot-worker-grid]')).not.toBeNull()
    expect(badge?.querySelectorAll('[data-bot-worker-grid] > span')).toHaveLength(9)
    expect(badge?.querySelector('[data-bot-worker-count]')?.textContent).toBe('3')
  })

  it('hides the worker badge when the count is zero', () => {
    const { container } = renderIndicator({ ...idle, activeWorkerCount: 0 })
    expect(container.querySelector('[data-bot-worker-badge]')).toBeNull()
    expect(container.querySelector('[data-bot-worker-grid]')).toBeNull()
    expect(container.querySelector('[data-bot-activity-spinner]')).toBeNull()
    expect(container.querySelector('[data-sidebar-bot-status-dot]')).toBeNull()
  })

  it('shows the worker badge and the blue spinner side by side, badge first', () => {
    const { container } = renderIndicator({
      ownStatus: 'working',
      attention: false,
      unread: false,
      activeWorkerCount: 3
    })
    const cluster = container.querySelector('[data-bot-activity-cluster]')!
    expect(cluster.children).toHaveLength(2)
    expect(cluster.children[0]?.getAttribute('data-bot-worker-badge')).not.toBeNull()
    expect(cluster.children[1]?.getAttribute('data-bot-activity-spinner')).not.toBeNull()
    expect(cluster.textContent).toBe('3')
  })

  it('keeps static dots for unread and needs-you when the bot itself is idle', () => {
    const unread = renderIndicator({ ...idle, unread: true })
    const unreadDot = unread.container.querySelector('[data-sidebar-bot-status-dot="unread"]')
    expect(unreadDot).not.toBeNull()
    expect(unreadDot?.className).toContain('bg-sky-500')
    expect(unreadDot?.getAttribute('title')).toBeNull()
    expect(unread.container.querySelector('[data-bot-activity-spinner]')).toBeNull()
    cleanup()

    const needsYou = renderIndicator({ ...idle, attention: true })
    const attentionDot = needsYou.container.querySelector(
      '[data-sidebar-bot-status-dot="needs-you"]'
    )
    expect(attentionDot).not.toBeNull()
    expect(attentionDot?.className).toContain('bg-sky-500')
    expect(attentionDot?.getAttribute('title')).toBeNull()
    expect(needsYou.container.querySelector('[data-bot-activity-spinner]')).toBeNull()
  })
})
