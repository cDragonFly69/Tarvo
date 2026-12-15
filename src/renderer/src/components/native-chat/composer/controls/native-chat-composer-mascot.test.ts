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

it('caps the habitat glow breath to stepped compositor frames', () => {
  const animationRule = /animation:ag-prism-hab-breath[^;}]+/.exec(rig.HABITAT_LIGHT_CSS)?.[0] ?? ''
  expect(animationRule).toContain('steps(8,end) infinite')
  expect(animationRule).not.toContain('ease-in-out')
})

it('moves pixel companion actors on the 100ms tick without CSS transform tweening', () => {
  expect(cssRule(mascotCss, '.ag-cs-dual-stage .ag-v2-mascot-actor {')).not.toMatch(
    /transition:\s*transform/
  )
  expect(cssRule(mascotCss, '.ag-cs-dual-stage .ag-v2-mini-crab-canvas {')).not.toMatch(
    /transition:\s*transform/
  )
})
