import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'
import product from '../../../../src/shared/product/product-identity.json' with { type: 'json' }
import mark from '../../../../src/shared/product/product-mark.json' with { type: 'json' }

const root = path.resolve(import.meta.dirname, '../../../..')
const stale = /(?<![A-Za-z0-9_])(?:Tavro|Dravion|DRAVION)(?![A-Za-z0-9_])/
const failures = []
const packageInfo = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8'))
assert.equal(
  packageInfo.name,
  product.compatibility.dataDirectory,
  'Preserve the pre-ready data identity'
)
let entries = 0
function checkValues(value, location) {
  if (typeof value === 'string') {
    entries++
    const prose = value.replace(/https?:\/\/\S+|`[^`]*`/g, '')
    if (stale.test(prose)) {
      failures.push(location)
    }
  } else if (value && typeof value === 'object') {
    for (const [key, child] of Object.entries(value)) {
      checkValues(child, `${location}.${key}`)
    }
  }
}
for (const directory of [
  'src/renderer/src/i18n/locales',
  'mobile/src/i18n/locales',
  'mobile/locales'
]) {
  for (const file of readdirSync(path.join(root, directory)).filter((name) =>
    name.endsWith('.json')
  )) {
    checkValues(
      JSON.parse(readFileSync(path.join(root, directory, file), 'utf8')),
      `${directory}/${file}`
    )
  }
}
for (const file of [
  'src/renderer/index.html',
  'src/renderer/web-index.html',
  'src/renderer/space.html',
  'src/renderer/popout.html'
]) {
  const title = readFileSync(path.join(root, file), 'utf8').match(/<title>(.*?)<\/title>/)?.[1]
  assert.ok(title?.startsWith(product.name), `${file}: unexpected window title`)
}
for (const name of ['build-mobile-web-app-bundle', 'write-placeholder-mobile-web-bundle']) {
  assert.ok(
    readFileSync(
      path.join(root, `config/scripts/build/mobile-web-app/${name}.mjs`),
      'utf8'
    ).includes(`<title>${product.name}</title>`),
    'Mobile web title must use the current product name'
  )
}
const { MACOS_FOLDER_USAGE_DESCRIPTIONS } = createRequire(import.meta.url)(
  '../macos/macos-folder-usage-descriptions.cjs'
)
for (const description of Object.values(MACOS_FOLDER_USAGE_DESCRIPTIONS)) {
  assert.ok(
    description.startsWith(`${product.name} `),
    'Folder permission prompts must use the current brand'
  )
}
const extension = JSON.parse(
  readFileSync(path.join(root, 'resources/code-workbench-extension/package.json'), 'utf8')
)
assert.equal(extension.displayName, `${product.name} Workbench`)
assert.equal(
  JSON.parse(readFileSync(path.join(root, 'mobile/app.json'), 'utf8')).expo.name,
  product.name
)
for (const file of [
  'assets/brand/tavro-mark.svg',
  'resources/logo.svg',
  'resources/icon-source/icon.icon/Assets/logo.svg'
]) {
  assert.ok(readFileSync(path.join(root, file), 'utf8').includes(mark.path), `${file}: stale logo`)
}
assert.deepEqual(failures, [], `Old product labels: ${failures.join(', ')}`)
console.log(
  JSON.stringify({
    name: product.name,
    checkedTranslationValues: entries,
    staleLabels: failures.length,
    titles: 5,
    logoSources: 3
  })
)
