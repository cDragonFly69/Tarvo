import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { expect, it } from 'vitest'

const require = createRequire(import.meta.url)
const rig = require('../../../../vendor/obsidian-prism/dual-mascot-rig.js') as {
  HABITAT_LIGHT_CSS: string
}
const mascotCss = readFileSync(join(import.meta.dirname, 'native-chat-composer-mascot.css'), 'utf8')

function cssRule(source: string, opening: string): string {
  const start = source.indexOf(opening)
  expect(start).toBeGreaterThan(-1)
  return source.slice(start, source.indexOf('}', start) + 1)
}

it('keeps the foreground habitat glow breath continuously smooth', () => {
  const animationRule = /animation:ag-prism-hab-breath[^;}]+/.exec(rig.HABITAT_LIGHT_CSS)?.[0] ?? ''
  expect(animationRule).toContain('ease-in-out infinite')
  expect(animationRule).not.toContain('steps(')
  expect(rig.HABITAT_LIGHT_CSS).toMatch(
    /@media \(prefers-reduced-motion:reduce\)\{html:not\(\[data-ag-cs-ignore-rm="1"\]\) [^}]*animation:none!important/
  )
})

it('smooths foreground companion actors and keeps direct drags untweened', () => {
  expect(cssRule(mascotCss, '.ag-cs-dual-stage .ag-v2-mascot-actor {')).toContain(
    'transition: transform 0.22s cubic-bezier(0.22, 1, 0.36, 1);'
  )
  expect(cssRule(mascotCss, '.ag-cs-dual-stage .ag-v2-mini-crab-canvas {')).toContain(
    'transition: transform 0.1s linear;'
  )
  expect(
    cssRule(
      mascotCss,
      ".ag-cs-dual-stage :is(.ag-v2-mascot-actor, .ag-v2-mini-crab-canvas):is(:active, [data-direct='1']) {"
    )
  ).toContain('transition: none !important;')
})
