// @vitest-environment happy-dom
import { cleanup, render } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { useOwningBotForSubsession } from './bot-dispatch-navigation'

const NO_BOTS = []

vi.mock('@/lib/bot-catalog', async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>()
  return { ...actual, useBots: () => NO_BOTS }
})

function OwningBotProbe({ worktreeId }: { worktreeId: string | null }): React.JSX.Element {
  const bot = useOwningBotForSubsession(worktreeId)
  return <div data-owning-bot={bot?.id ?? 'none'} />
}

afterEach(() => {
  cleanup()
})

describe('useOwningBotForSubsession', () => {
  it('mounts for a folder-workspace chat whose owner is not a worktree', () => {
    const { container } = render(<OwningBotProbe worktreeId="folder:fw-rust" />)
    expect(container.querySelector('[data-owning-bot="none"]')).not.toBeNull()
  })

  it('mounts without an owner workspace id', () => {
    const { container } = render(<OwningBotProbe worktreeId={null} />)
    expect(container.querySelector('[data-owning-bot="none"]')).not.toBeNull()
  })
})
