import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'

const css = readFileSync(join(import.meta.dirname, 'main.css'), 'utf8')

function block(opening: string): string {
  const start = css.indexOf(opening)
  expect(start, `missing ${opening}`).toBeGreaterThan(-1)
  return css.slice(start, css.indexOf('}', start) + 1)
}

it('pauses all CSS animations while the window is hidden or unfocused', () => {
  const rule = block('html[data-window-inactive] *')
  expect(rule).toContain('animation-play-state: paused !important')
})

it.each([
  [
    "[data-model-trigger-marquee][data-overflow='true'] [data-model-trigger-marquee-track] {",
    'model-trigger-marquee',
    'steps(48, end)'
  ],
  [
    "[data-model-trigger-meter][data-effort-tier='max'] {",
    'effort-meter-lumesec-breathe',
    'steps(8, end)'
  ],
  ['[data-task-step-dots] > span {', 'task-step-dot-pulse', 'steps(8, end)'],
  ['[data-task-working-shimmer] {\n  background:', 'task-working-shimmer', 'steps(12, end)'],
  ['.worker-dock-dot-grid > *,', 'worker-dock-dot-wave', 'steps(8, end)']
])('steps %s animations to bounded frames', (selector, animationName, timing) => {
  const rule = block(selector)
  expect(rule).toContain(`animation: ${animationName}`)
  expect(rule).toContain(timing)
  expect(rule).not.toContain('ease-in-out infinite')
})
