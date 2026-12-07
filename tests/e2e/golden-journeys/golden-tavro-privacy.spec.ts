import { expect } from '@stablyai/playwright-test'
import { test } from '../desktop/electron-fixtures/tavro-app'

test.use({
  seedTestRepo: false,
  tavroAppExtraEnv: {
    CI: '',
    DO_NOT_TRACK: '',
    TAVRO_TELEMETRY_DISABLED: '',
    TAVRO_DIAGNOSTICS_DISABLED: ''
  }
})

test('Dravion keeps diagnostics local despite legacy telemetry consent @golden', async ({
  electronApp,
  tavroPage
}, testInfo) => {
  // Reduce the shared 120-second budget to this task's 60-second process limit.
  test.setTimeout(60_000)
  await tavroPage.setViewportSize({ width: 1280, height: 860 })
  await tavroPage.evaluate(async () => {
    const store = window.__store!.getState()
    await store.updateSettings({
      uiLanguage: 'zh',
      experimentalAppRail: true,
      telemetry: { ...store.settings!.telemetry!, optedIn: true }
    })
  })
  expect(
    await electronApp.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows().every((win) => !win.isVisible())
    )
  ).toBe(true)

  await tavroPage.locator('[data-app-rail-item="account"]').click()
  const menu = tavroPage.getByRole('menu')
  await expect(menu.getByRole('menuitem', { name: '重启 Dravion' })).toBeVisible()
  await expect(
    menu.getByRole('menuitem', {
      name: /发送反馈|里程碑|入门引导|文档|变更日志|GitHub|Discord|^X$|检查更新/
    })
  ).toHaveCount(0)
  await tavroPage.mouse.move(640, 400)
  await tavroPage.screenshot({
    path: testInfo.outputPath('menu-light.png'),
    animations: 'disabled'
  })
  await menu.getByRole('menuitem', { name: /键盘快捷键/ }).click()
  await expect(tavroPage.getByRole('heading', { name: /键盘快捷键|快捷键/ }).first()).toBeVisible()

  await tavroPage.evaluate(() => {
    const store = window.__store!.getState()
    store.openSettingsTarget({ pane: 'privacy', repoId: null })
    store.openSettingsPage()
  })
  await expect(tavroPage.getByText('仅保留本地诊断', { exact: true })).toBeVisible()
  await expect(tavroPage.getByRole('switch', { name: /分享匿名使用数据/ })).toHaveCount(0)
  await expect(tavroPage.getByRole('button', { name: /发送给支持|发送到支持/ })).toHaveCount(0)
  await tavroPage.getByRole('button', { name: '创建诊断文件' }).click()
  await expect(tavroPage.getByText(/本地诊断文件已生成/)).toBeVisible()
  await expect(tavroPage.getByRole('button', { name: '打开查看文件' })).toBeVisible()
  await tavroPage.screenshot({
    path: testInfo.outputPath('privacy-local.png'),
    animations: 'disabled'
  })
  await tavroPage.getByRole('button', { name: '放弃', exact: true }).click()
  await expect(tavroPage.getByRole('button', { name: '创建诊断文件' })).toBeVisible()

  await tavroPage.evaluate(async () => {
    await window.__store!.getState().updateSettings({ theme: 'dark' })
  })
  await tavroPage.setViewportSize({ width: 900, height: 700 })
  await expect(tavroPage.locator('html')).toHaveClass(/dark/)
  await expect(tavroPage.getByText('仅保留本地诊断', { exact: true })).toBeVisible()
  await tavroPage.screenshot({
    path: testInfo.outputPath('privacy-dark-narrow.png'),
    animations: 'disabled'
  })

  await tavroPage.evaluate(() => {
    window.__store!.getState().openSettingsTarget({ pane: 'appearance', repoId: null })
  })
  await tavroPage.getByRole('combobox', { name: '语言', exact: true }).click()
  await tavroPage.getByText('更多语言…', { exact: true }).click()
  const languageDialog = tavroPage.getByRole('dialog')
  await expect(languageDialog.getByRole('heading', { name: '显示语言' })).toBeVisible()
  await expect(languageDialog.getByRole('button', { name: '请求添加语言' })).toHaveCount(0)
  await expect(languageDialog.getByText('English', { exact: true }).first()).toBeVisible()
  await languageDialog.getByRole('textbox').fill('zzzz-request-disabled')
  await expect(languageDialog.getByRole('button', { name: /请求添加/ })).toHaveCount(0)
  await tavroPage.keyboard.press('Escape')

  expect(await tavroPage.evaluate(() => window.api.telemetryGetConsentState())).toEqual({
    effective: 'disabled',
    reason: 'product_disabled'
  })
  await expect(tavroPage.evaluate(() => window.api.telemetrySetOptIn(true))).rejects.toThrow(
    'Tavro telemetry is disabled in Dravion.'
  )
  await tavroPage.evaluate(() => window.api.telemetryAcknowledgeBanner())
  await expect(
    tavroPage.evaluate(() => window.api.diagnostics.uploadBundle('untrusted-id'))
  ).rejects.toThrow('Tavro diagnostics service is disabled in Dravion.')
  await expect(tavroPage.evaluate(() => window.api.updater.check())).rejects.toThrow(
    'Tavro updates service is disabled in Dravion.'
  )
  await expect(tavroPage.evaluate(() => window.api.updater.download())).rejects.toThrow(
    'Tavro updates service is disabled in Dravion.'
  )
  await expect(
    tavroPage.evaluate(() =>
      window.api.feedback.submit({
        feedback: 'local policy check',
        submitAnonymously: true,
        githubLogin: null,
        githubEmail: null
      })
    )
  ).rejects.toThrow('Tavro feedback service is disabled in Dravion.')

  await tavroPage.reload()
  await tavroPage.waitForFunction(() => Boolean(window.__store))
  expect(await tavroPage.evaluate(() => window.api.telemetryGetConsentState())).toEqual({
    effective: 'disabled',
    reason: 'product_disabled'
  })
  expect(
    await electronApp.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows().every((win) => !win.isVisible())
    )
  ).toBe(true)
})
