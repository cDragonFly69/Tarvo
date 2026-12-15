import { readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { expect } from '@stablyai/playwright-test'
import { test } from '../desktop/electron-fixtures/tavro-app'
import { activateGoldenWorktree } from './golden-source-control'

const SOURCE = `export type ReviewChange = {
  path: string
  author: 'agent' | 'you'
  additions: number
  deletions: number
}

/** Keep each change attached to the project that owns it. */
export function summarizeChanges(changes: readonly ReviewChange[]) {
  return changes.reduce(
    (summary, change) => ({
      files: summary.files + 1,
      additions: summary.additions + change.additions,
      deletions: summary.deletions + change.deletions
    }),
    { files: 0, additions: 0, deletions: 0 }
  )
}

export const reviewChanges: ReviewChange[] = [
  { path: 'src/workspace.ts', author: 'agent', additions: 12, deletions: 3 },
  { path: 'src/search.ts', author: 'you', additions: 4, deletions: 1 }
]

export const summary = summarizeChanges(reviewChanges)
`

test('@golden Code mode opens the workspace, searches, saves and observes external edits', async ({
  electronApp,
  tavroPage,
  seededRepoPath,
  testRepoPath
}, testInfo) => {
  const filePath = path.join(seededRepoPath, 'code-review.ts')
  writeFileSync(filePath, SOURCE)
  await tavroPage.setViewportSize({ width: 1440, height: 960 })
  await activateGoldenWorktree(tavroPage, testRepoPath, seededRepoPath)
  await tavroPage.evaluate(() => window.__store!.getState().updateSettings({ uiLanguage: 'zh' }))
  expect(
    await electronApp.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows().every((window) => !window.isVisible())
    )
  ).toBe(true)
  const cdp = await tavroPage.context().newCDPSession(tavroPage)
  await cdp.send('Emulation.setFocusEmulationEnabled', { enabled: true })
  const errors: string[] = []
  tavroPage.on('pageerror', (error) => errors.push(error.message))
  const enter = tavroPage.locator('[data-code-mode-option="code"]:visible')
  const code = tavroPage.locator('[data-openidea]')
  const editor = code.locator('.cm-content')
  const input = code.locator('[data-tool="text"] input')
  const dirty = code.locator('[data-code-unsaved]')
  await enter.click()
  await expect(code.locator('[data-code-project-root]')).toContainText(seededRepoPath)
  await code.getByRole('treeitem').filter({ hasText: 'code-review.ts' }).dblclick()
  await expect(editor).toContainText('summarizeChanges')
  await expect(code.locator('iframe')).toHaveCount(0)
  await code.getByRole('treeitem').filter({ hasText: /^src$/ }).click()
  await expect(code.getByRole('treeitem').filter({ hasText: 'index.ts' })).toBeVisible()
  for (const theme of ['light', 'dark'] as const) {
    await tavroPage.evaluate((theme) => window.__store!.getState().updateSettings({ theme }), theme)
    await expect
      .poll(() => tavroPage.evaluate(() => document.documentElement.classList.contains('dark')))
      .toBe(theme === 'dark')
    await tavroPage.screenshot({
      path: testInfo.outputPath(`openidea-${theme}.png`),
      animations: 'disabled'
    })
  }
  await editor.focus()
  await tavroPage.keyboard.press('ControlOrMeta+P')
  const quick = code.locator('[data-tool="files"] input')
  await quick.fill('code-review')
  await expect(code.locator('#tcode-hit-0')).toContainText('code-review.ts')
  await quick.press('Escape')
  await editor.focus()
  await tavroPage.keyboard.press('ControlOrMeta+End')
  await tavroPage.keyboard.insertText('\n// Reviewed in TCode\n')
  await expect(dirty).toBeVisible()
  await code.locator('[data-code-mode-option="conversation"]').click()
  await expect(code).toBeHidden()
  await enter.click()
  await expect(editor).toContainText('Reviewed in TCode')
  await editor.focus()
  await tavroPage.keyboard.press('ControlOrMeta+S')
  await expect.poll(() => readFileSync(filePath, 'utf8')).toContain('Reviewed in TCode')
  await expect(dirty).toHaveCount(0)
  writeFileSync(filePath, readFileSync(filePath, 'utf8').replace('additions: 12', 'additions: 24'))
  await expect(editor).toContainText(/additions:\s*24/, { timeout: 15000 })
  await editor.focus()
  await tavroPage.keyboard.press('ControlOrMeta+Shift+F')
  await input.fill('summarizeChanges')
  await expect(code.locator('#tcode-hit-0')).toContainText('code-review.ts')
  await input.press('Enter')
  await expect
    .poll(() => tavroPage.evaluate(() => window.getSelection()?.toString()))
    .toBe('summarizeChanges')
  await expect(dirty).toHaveCount(0)
  await tavroPage.setViewportSize({ width: 920, height: 680 })
  await tavroPage.screenshot({
    path: testInfo.outputPath('openidea-search.png'),
    animations: 'disabled'
  })
  await editor.focus()
  await tavroPage.keyboard.press('ControlOrMeta+End')
  await tavroPage.keyboard.insertText('// Unsaved human draft\n')
  await expect(dirty).toBeVisible()
  writeFileSync(filePath, `${readFileSync(filePath, 'utf8')}// External agent edit\n`)
  await tavroPage.keyboard.press('ControlOrMeta+S')
  await expect(code.getByRole('alert')).toContainText(/disk|磁盘/)
  expect(readFileSync(filePath, 'utf8')).not.toContain('Unsaved human draft')
  await expect(editor).toContainText('Unsaved human draft')
  await code.getByRole('alert').getByRole('button').click()
  await tavroPage.getByRole('button', { name: /放弃更改|Discard changes/ }).click()
  await expect(dirty).toHaveCount(0)
  await expect(editor).toContainText('External agent edit')
  await code.getByRole('button', { name: /新建终端|New terminal/, exact: true }).click()
  await expect(
    code.locator('[data-code-conversation-target] [data-terminal-workbench-container]')
  ).toBeVisible()
  const terminal = code.locator('.xterm-screen:visible').first()
  await expect(terminal).toBeVisible()
  await expect.poll(() => terminal.evaluate((element) => element.clientHeight)).toBeGreaterThan(240)
  await tavroPage.screenshot({ path: testInfo.outputPath('terminal.png') })
  expect(errors).toEqual([])
  expect(
    await electronApp.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows().every((window) => !window.isVisible())
    )
  ).toBe(true)
})
