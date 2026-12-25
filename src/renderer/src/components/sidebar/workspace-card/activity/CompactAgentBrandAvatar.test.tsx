// @vitest-environment happy-dom

import { cleanup, render } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { CompactAgentBrandAvatar } from './CompactAgentBrandAvatar'

afterEach(cleanup)

function avatarTokens(container: HTMLElement): string[] {
  const avatar = container.querySelector<HTMLElement>('[data-compact-agent-avatar]')
  expect(avatar).not.toBeNull()
  return (avatar?.className ?? '').split(/\s+/).filter(Boolean)
}

describe('CompactAgentBrandAvatar', () => {
  it.each([
    ['codex', 'Codex', 'svg'],
    ['claude', 'Claude', 'svg'],
    ['grok', 'Grok', 'svg'],
    ['antigravity', 'Antigravity', 'img']
  ] as const)(
    'renders %s as a transparent 18px slot with a 14px brand icon',
    (agentType, label, tagName) => {
      const { container } = render(
        <CompactAgentBrandAvatar agentType={agentType} state="working" />
      )
      const avatar = container.querySelector<HTMLElement>('[data-compact-agent-avatar]')
      const tokens = avatarTokens(container)

      expect(avatar?.getAttribute('data-avatar-state')).toBe('working')
      expect(avatar?.getAttribute('title')).toBe(label)
      expect(tokens).toEqual(
        expect.arrayContaining(['size-[18px]', 'place-items-center', 'bg-transparent'])
      )
      expect(tokens.filter((token) => /^(?:bg-card|border|shadow|rounded-md)/.test(token))).toEqual(
        []
      )

      const icon = avatar?.querySelector(tagName)
      expect(icon).not.toBeNull()
      expect(icon?.getAttribute('width')).toBe('14')
      expect(icon?.getAttribute('height')).toBe('14')
    }
  )

  it('defaults data-avatar-state to idle', () => {
    const { container } = render(<CompactAgentBrandAvatar agentType="codex" />)
    expect(
      container.querySelector('[data-compact-agent-avatar]')?.getAttribute('data-avatar-state')
    ).toBe('idle')
  })
})
