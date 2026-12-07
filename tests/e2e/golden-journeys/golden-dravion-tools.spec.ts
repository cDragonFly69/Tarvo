import { expect } from '@stablyai/playwright-test'
import { test } from '../desktop/electron-fixtures/tavro-app'

test.use({ seedTestRepo: false })

test('Dravion tools retain local notes and settings in the Tavro window @golden', async ({
  electronApp,
  tavroPage
}, testInfo) => {
  await tavroPage.setViewportSize({ width: 1280, height: 860 })
  await tavroPage.evaluate(() => window.__store!.getState().updateSettings({ uiLanguage: 'zh' }))
  expect(
    await electronApp.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows().every((window) => !window.isVisible())
    )
  ).toBe(true)
  const knowledge = tavroPage.getByRole('button', { name: /^(知识库|Knowledge)$/ }).first()
  if (!(await knowledge.isVisible())) {
    await tavroPage.getByRole('button', { name: /^(工具|Tools)$/ }).click()
    await tavroPage.getByRole('menuitem', { name: /知识库|Knowledge/ }).click()
  } else {
    await knowledge.click()
  }
  await tavroPage.getByRole('button', { name: '添加笔记', exact: true }).click()
  await tavroPage.getByLabel('标题', { exact: true }).fill('Tavro 迁移验证')
  await tavroPage
    .getByLabel('正文（Markdown）', { exact: true })
    .fill('保留 Tavro 原有工作台。\n\n这条笔记验证本地保存、检索和重开。')
  await tavroPage.getByRole('button', { name: '保存', exact: true }).click()
  await expect(tavroPage.getByRole('heading', { name: 'Tavro 迁移验证' })).toBeVisible()
  await tavroPage.screenshot({ path: testInfo.outputPath('knowledge-light.png') })
  await tavroPage.reload()
  await tavroPage.waitForFunction(() => Boolean(window.__store))
  await tavroPage.evaluate(() => window.__store!.getState().setActiveView('knowledge'))
  await tavroPage.getByLabel('搜索最近 60 条卡片').fill('Tavro 迁移验证')
  await tavroPage.getByRole('button', { name: /Tavro 迁移验证/ }).click()
  await expect(tavroPage.getByRole('heading', { name: 'Tavro 迁移验证' })).toBeVisible()
  await tavroPage.evaluate(() => window.__store!.getState().setActiveView('image-studio'))
  await tavroPage.getByRole('button', { name: '选择账号' }).click()
  await expect(tavroPage.getByText('先在 Tavro 添加并登录 Codex 账号。')).toBeVisible()
  await expect(tavroPage.getByRole('dialog')).toHaveCSS('opacity', '1')
  await tavroPage.screenshot({ path: testInfo.outputPath('image-studio-no-account.png') })
  await tavroPage.keyboard.press('Escape')
  const state = await tavroPage.evaluate(async () => {
    const translation = window.api.nativeChatTranslation!
    const network = window.api.settings.managedNetwork!
    const before = await network.get()
    const saved = await network.save({
      settings: { ...before.settings, blockedHosts: ['blocked.example.invalid'] },
      revision: before.revision
    })
    await translation.setFlag('incoming', true)
    return { network: saved, translation: await translation.state() }
  })
  expect(state.network.settings.blockedHosts).toEqual(['blocked.example.invalid'])
  expect(state.translation.incoming).toBe(true)
  await expect(tavroPage.evaluate(() => window.api.ccSwitch!.list('codex'))).rejects.toThrow(
    'CC Switch configuration was not found on this computer.'
  )
  await tavroPage.reload()
  await tavroPage.waitForFunction(() => Boolean(window.api.nativeChatTranslation))
  expect(
    await tavroPage.evaluate(async () => (await window.api.nativeChatTranslation!.state()).incoming)
  ).toBe(true)
  expect(
    await tavroPage.evaluate(
      async () => (await window.api.settings.managedNetwork!.get()).settings.blockedHosts
    )
  ).toEqual(['blocked.example.invalid'])
})
