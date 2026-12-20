import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'

const css = readFileSync(join(import.meta.dirname, 'main.css'), 'utf8')

function block(opening: string): string {
  const start = css.indexOf(opening)
  expect(start, `missing ${opening}`).toBeGreaterThan(-1)
  return css.slice(start, css.indexOf('}', start) + 1)
}

it('pauses all CSS animations and backdrop blur while the window is hidden or unfocused', () => {
  const rule = block('html[data-window-inactive] *')
  expect(rule).toContain('animation-play-state: paused !important')
  expect(rule).toContain('backdrop-filter: none !important')
  expect(rule).toContain('-webkit-backdrop-filter: none !important')
})

it('keeps compositor hints only on elements that are actually moving or visible', () => {
  expect(block('[data-model-trigger-marquee-track] {')).not.toContain('will-change')
  expect(
    block("[data-model-trigger-marquee][data-overflow='true'] [data-model-trigger-marquee-track] {")
  ).toContain('will-change: transform')
  expect(block('.ag-cs-smooth-caret {')).not.toContain('will-change')
  expect(block(".ag-cs-smooth-caret[data-ag-cs-caret-visible='1'] {")).toContain(
    'will-change: transform, opacity'
  )
  expect(block('.feature-wall-bubble {')).not.toContain('will-change')
  expect(block('.feature-wall-bubble.in-flight {')).toContain('will-change:')
})

it('places the reduced-motion override after the shimmer and step-dot rules it disables', () => {
  const opening =
    "@media (prefers-reduced-motion: reduce) {\n  [data-model-trigger-marquee][data-overflow='true'] [data-model-trigger-marquee-track],"
  const start = css.indexOf(opening)
  expect(start).toBeGreaterThan(-1)
  expect(start).toBeGreaterThan(css.indexOf('animation: task-step-dot-pulse'))
  expect(start).toBeGreaterThan(css.indexOf('animation: task-working-shimmer'))
  const reduced = css.slice(start, css.indexOf('\n}', start) + 2)
  expect(reduced).toContain('[data-task-step-dots] > span,')
  expect(reduced).toContain('[data-task-working-shimmer] {')
  expect(reduced).toContain('animation: none;')
})

it.each([
  [
    "[data-model-trigger-marquee][data-overflow='true'] [data-model-trigger-marquee-track] {",
    'model-trigger-marquee',
    'ease-in-out infinite alternate'
  ],
  [
    "[data-model-trigger-meter][data-effort-tier='max'] {",
    'effort-meter-lumesec-breathe',
    'ease-in-out infinite'
  ],
  ['[data-task-step-dots] > span {', 'task-step-dot-pulse', 'ease-in-out infinite'],
  ['[data-task-working-shimmer] {\n  background:', 'task-working-shimmer', 'linear infinite'],
  ['.worker-dock-dot-grid > *,', 'worker-dock-dot-wave', 'ease-in-out infinite both'],
  ['\n.native-chat-thinking-pulse {', 'native-chat-thinking-pulse', 'ease-in-out infinite']
])(
  'keeps foreground %s animations smooth without stepped frames',
  (selector, animationName, timing) => {
    const rule = block(selector)
    expect(rule).toContain(`animation: ${animationName}`)
    expect(rule).toContain(timing)
    expect(rule).not.toContain('steps(')
  }
)
