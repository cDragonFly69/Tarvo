// @vitest-environment happy-dom

import { cleanup, render } from '@testing-library/react'
import { afterEach, expect, it } from 'vitest'
import { IconStack } from './IconStack'

afterEach(cleanup)

it('draws stacked icons without background or border chips', () => {
  const { container } = render(
    <IconStack
      items={[
        { key: 'a', icon: <span>A</span> },
        { key: 'b', icon: <span>B</span> }
      ]}
    />
  )
  const root = container.firstElementChild
  expect(root).not.toBeNull()
  const items = Array.from(root?.children ?? [])
  expect(items).toHaveLength(2)
  for (const item of items) {
    const tokens = (item.className ?? '').split(/\s+/).filter(Boolean)
    expect(tokens).toEqual(
      expect.arrayContaining(['size-4', 'items-center', 'justify-center', 'bg-transparent'])
    )
    expect(tokens.filter((token) => /^(?:bg-card|bg-worktree|border|shadow)/.test(token))).toEqual(
      []
    )
  }
})
