const { createRequire } = require('node:module')
const fs = require('node:fs/promises')
const path = require('node:path')
const assert = require('node:assert/strict')
const load = createRequire(path.join(process.cwd(), 'package.json'))
const { chromium } = load('playwright-core')
const output = path.join(process.cwd(), 'docs/reports/assets/2026-12-08-quota-ui-proposal')
const checks = []
const errors = []
let browser
let failed
async function record(name, action) {
  await action()
  checks.push({ name, passed: true })
}
;(async () => {
  await fs.mkdir(output, { recursive: true })
  try {
    const source = await fs.readFile('/private/tmp/tavro-quota-preview-rendered.html', 'utf8')
    const marker = 'const root = document.getElementById(&#x27;tavro-quota-preview&#x27;);'
    assert.equal(source.split(marker).length, 2, 'one editable mockup')
    const harness =
      'globalThis.quotaDesignControls=[];globalThis.Tweak=class{constructor(options){this.options=options;}addSelect(object,property){globalThis.quotaDesignControls.push({object,property,change:this.options.onChange});}addToggle(object,property){this.addSelect(object,property);}};'
    await fs.writeFile(
      '/private/tmp/tavro-quota-preview-instrumented.html',
      source.replace(marker, harness + marker)
    )
    browser = await chromium.launch({
      channel: 'chrome',
      headless: true,
      proxy: process.env.HTTPS_PROXY ? { server: process.env.HTTPS_PROXY } : undefined
    })
    const page = await browser.newPage({
      viewport: { width: 1024, height: 900 },
      colorScheme: 'light',
      reducedMotion: 'reduce'
    })
    page.on('pageerror', (error) => errors.push(error.message))
    await page.goto('file:///private/tmp/tavro-quota-preview-instrumented.html', {
      waitUntil: 'networkidle',
      timeout: 25000
    })
    const frame = page.frames().find((candidate) => candidate !== page.mainFrame())
    assert.ok(frame, 'visualization iframe exists')
    await frame.locator('#q-accounts').waitFor()
    const setDesign = async (property, value) =>
      frame.evaluate(
        ({ property, value }) => {
          const control = globalThis.quotaDesignControls.find((item) => item.property === property)
          if (!control) {
            throw new Error(`Missing design control: ${property}`)
          }
          control.object[property] = value
          control.change()
        },
        { property, value }
      )
    const screenshot = async (name) =>
      frame
        .locator('#tavro-quota-preview')
        .screenshot({ path: path.join(output, name), animations: 'disabled' })
    const cleanLayout = async () => {
      const overflow = await frame.evaluate(() => {
        const root = document.getElementById('tavro-quota-preview')
        const bounds = root.getBoundingClientRect()
        return [...root.querySelectorAll('*')]
          .filter((element) => {
            const rect = element.getBoundingClientRect()
            return (
              rect.width > 0 &&
              rect.height > 0 &&
              (rect.right > bounds.right + 1 || rect.left < bounds.left - 1)
            )
          })
          .map((element) => element.className.baseVal || element.className)
          .slice(0, 5)
      })
      assert.deepEqual(overflow, [])
    }
    await record('初始双窗口 63% / 82% 与 2/3 可用账号', async () => {
      assert.match(await frame.locator('#q-metrics').innerText(), /63/)
      assert.match(await frame.locator('#q-metrics').innerText(), /82/)
      assert.match(await frame.locator('#q-account-count').innerText(), /2 \/ 3/)
      await cleanLayout()
      await screenshot('proposal-light.png')
    })
    await record('展开备用账号，面板顶部与行头保持位置', async () => {
      const headerY = (await frame.locator('.q-panel-header').boundingBox()).y
      const rowY = (await frame.locator('[data-expand="backup"]').boundingBox()).y
      await frame.locator('[data-expand="backup"]').click()
      assert.equal(await frame.locator('#q-details-backup').isVisible(), true)
      assert.equal((await frame.locator('.q-panel-header').boundingBox()).y, headerY)
      assert.equal((await frame.locator('[data-expand="backup"]').boundingBox()).y, rowY)
    })
    await record('切换备用账号，详情与模型菜单同步', async () => {
      await frame.locator('.q-accounts-heading').scrollIntoViewIfNeeded()
      await frame.locator('#q-accounts [data-switch="backup"]').click()
      assert.match(await frame.locator('#q-identity').innerText(), /备用账号/)
      assert.match(await frame.locator('#q-mini-picker').innerText(), /备用账号/)
      assert.match(await frame.locator('#q-metrics').innerText(), /92/)
      assert.match(await frame.locator('#q-announcement').innerText(), /后续消息/)
    })
    await record('键盘切换模型池', async () => {
      await frame.locator('[data-pool="0"]').focus()
      await page.keyboard.press('ArrowRight')
      assert.equal(await frame.locator('[data-pool="1"]').getAttribute('aria-selected'), 'true')
      assert.match(await frame.locator('#q-metrics').innerText(), /85/)
      await frame.locator('[data-pool="0"]').click()
    })
    await record('模型菜单选择账号与 Escape 关闭', async () => {
      await frame.locator('#q-mini-picker').click()
      assert.equal(await frame.locator('#q-mini-accounts').isVisible(), true)
      await page.keyboard.press('Escape')
      assert.equal(await frame.locator('#q-mini-accounts').isVisible(), false)
      await frame.locator('#q-mini-picker').click()
      await frame.locator('#q-mini-accounts [data-switch="work"]').click()
      assert.match(await frame.locator('#q-identity').innerText(), /工作账号/)
    })
    await record('低额度仅标剩余段并显示推荐账号', async () => {
      await setDesign('scenario', 'low')
      assert.equal(await frame.locator('#q-metrics [data-critical="true"]').count(), 1)
      assert.match(
        await frame.locator('#q-accounts [data-switch="backup"]').innerText(),
        /推荐切换/
      )
      await screenshot('proposal-low.png')
    })
    await record('耗尽不计入可用账号，读数保持零', async () => {
      await setDesign('scenario', 'empty')
      assert.match(await frame.locator('#q-account-count').innerText(), /1 \/ 3/)
      assert.match(await frame.locator('#q-warning').innerText(), /已耗尽/)
    })
    await record('未知额度显示未获取，禁用切换并可刷新恢复', async () => {
      await setDesign('scenario', 'unknown')
      assert.equal(await frame.locator('#q-metrics [data-unknown="true"]').count(), 2)
      assert.match(await frame.locator('#q-account-count').innerText(), /1 \/ 3/)
      await frame.locator('#q-mini-picker').click()
      assert.equal(await frame.locator('#q-mini-accounts [data-switch="work"]').isDisabled(), true)
      await page.keyboard.press('Escape')
      await screenshot('proposal-unknown.png')
      await frame.locator('#q-refresh').click()
      assert.equal(await frame.locator('#q-refresh').isDisabled(), true)
      await frame.waitForFunction(() => !document.getElementById('q-refresh').disabled)
      assert.match(await frame.locator('#q-metrics').innerText(), /63/)
    })
    await record('刷新失败保留旧读数并排除可用账号计数', async () => {
      await setDesign('scenario', 'stale')
      assert.match(await frame.locator('#q-warning').innerText(), /保留上次读数/)
      assert.match(await frame.locator('#q-metrics').innerText(), /63/)
      assert.match(await frame.locator('#q-account-count').innerText(), /1 \/ 3/)
    })
    await record('模型池未知值不渲染 Infinity / NaN', async () => {
      await setDesign('scenario', 'normal')
      await frame.locator('[data-pool="1"]').click()
      await frame.locator('#q-mini-picker').click()
      assert.doesNotMatch(await frame.locator('#tavro-quota-preview').innerText(), /Infinity|NaN/)
      await page.keyboard.press('Escape')
      await frame.locator('[data-pool="0"]').click()
    })
    await record('三个提供商独立切换', async () => {
      for (const [key, title] of [
        ['codex', 'Codex'],
        ['claude', 'Claude'],
        ['gemini', 'Antigravity']
      ]) {
        await frame.locator(`[data-provider="${key}"]`).click()
        assert.equal(await frame.locator('#q-provider-name').innerText(), title)
      }
    })
    await record('暗色主题', async () => {
      await page.emulateMedia({ colorScheme: 'dark' })
      await cleanLayout()
      await screenshot('proposal-dark.png')
    })
    for (const width of [1024, 768, 736, 414, 375, 320]) {
      await record(`无横向溢出 ${width}px`, async () => {
        await page.setViewportSize({ width, height: 1000 })
        await cleanLayout()
        if (width === 375) {
          await screenshot('proposal-mobile.png')
        }
      })
    }
    await record('紧凑密度与隐藏恢复时间', async () => {
      await setDesign('density', 'compact')
      await setDesign('showReset', false)
      assert.equal(await frame.locator('.q-reset').count(), 0)
      await cleanLayout()
      await setDesign('showReset', true)
    })
    await record('无页面脚本异常', async () => assert.deepEqual(errors, []))
  } catch (error) {
    failed = error
  } finally {
    if (browser) {
      await browser.close()
    }
    const result = {
      date: '2026-12-08',
      kind: '互动设计原型，全部为合成账号和额度',
      node: process.version,
      checks,
      errors,
      failure: failed ? failed.message : null,
      browserClosed: Boolean(browser)
    }
    await fs.writeFile(path.join(output, 'validation.json'), `${JSON.stringify(result, null, 2)}\n`)
    console.log(
      JSON.stringify({
        checks: checks.length,
        passed: !failed,
        error: failed && failed.message,
        browserClosed: Boolean(browser)
      })
    )
  }
  if (failed) {
    throw failed
  }
})().catch((error) => {
  console.error(error.stack)
  process.exitCode = 1
})
