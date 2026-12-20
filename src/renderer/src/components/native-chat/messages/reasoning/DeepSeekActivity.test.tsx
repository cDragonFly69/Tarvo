// @vitest-environment happy-dom
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { cleanup, render } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { DeepSeekActivity } from './DeepSeekActivity'

afterEach(cleanup)

describe('DeepSeekActivity', () => {
  it('uses the monochrome token and a neutral continuous shimmer overlay', () => {
    const view = render(<DeepSeekActivity live seconds={11} activity="正在运行 3 条命令" />)
    const root = view.container.querySelector('[data-deepseek-activity]')!
    expect(root.className).toContain('text-chat-thinking-deepseek')
    expect(root.className).not.toContain('text-chat-file-link')
    expect(root.querySelector('.text-chat-file-link')).toBeNull()
    const overlay = root.querySelector('.live-activity-focus')!
    expect(overlay).not.toBeNull()
    expect(overlay.textContent).toContain('正在运行 3 条命令')
    const aligned = root.querySelector('.live-activity-focus-aligned')!
    expect(aligned.className).toContain('text-chat-foreground-faint')
    expect(aligned.className).not.toContain('text-chat-file-link')
  })

  it('keeps DeepSeek thinking tokens monochrome in both themes', () => {
    const css = readFileSync(join(import.meta.dirname, '../../../../assets/main.css'), 'utf8')
    expect(css).toContain('--chat-thinking-deepseek: #18181b;')
    expect(css).toContain('--chat-thinking-deepseek: #e4e4e7;')
    expect(css).not.toContain('#4d6bfe')
    expect(css).not.toContain('#7b93ff')
  })
})
