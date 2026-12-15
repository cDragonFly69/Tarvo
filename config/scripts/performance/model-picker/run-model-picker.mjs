import { build } from 'esbuild'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { _electron as electron } from 'playwright-core'

const profile = await mkdtemp(join(tmpdir(), 'tavro-picker-'))
const here = import.meta.dirname
const env = { ...process.env, TAVRO_BACKGROUND_LAUNCH: '1' }
delete env.ELECTRON_RUN_AS_NODE
const node = {
  bundle: true,
  platform: 'node',
  format: 'cjs',
  external: ['electron'],
  mainFields: ['module', 'main']
}
const rows = []
try {
  for (const [file, entry] of [
    ['reader.cjs', 'src/main/foreign-sqlite-readers/foreign-sqlite-reader-entry.ts'],
    ['main.cjs', join(here, 'picker-host.cjs')]
  ]) {
    await build({ ...node, entryPoints: [entry], outfile: join(profile, file) })
  }
  await build({
    ...node,
    stdin: {
      resolveDir: process.cwd(),
      contents: `
        const {contextBridge, ipcRenderer} = require('electron')
        contextBridge.exposeInMainWorld('baseline',${process.env.PICKER_BASELINE === '1'})
        contextBridge.exposeInMainWorld('probeDelay',${Number(process.env.PICKER_DELAY_MS ?? 120)})
        const {ccSwitchApi} = require('./src/preload/api/cc-switch/cc-switch-bridge')
        let times = []
        contextBridge.exposeInMainWorld('api',{ ccSwitch: {...ccSwitchApi,models:async input=>{
          const start=performance.now()
          try {return await ccSwitchApi.models(input)} finally {times.push(+(performance.now()-start).toFixed(2))}
        }}})
        contextBridge.exposeInMainWorld('ipcTimes',()=>times.splice(0))
        contextBridge.exposeInMainWorld('measure', (name, ...args) => ipcRenderer.invoke(name,...args))
      `
    },
    outfile: join(profile, 'preload.cjs')
  })
  await build({
    entryPoints: [join(here, 'picker-renderer.jsx')],
    bundle: true,
    jsx: 'automatic',
    alias: { '@': resolve('src/renderer/src') },
    define: { 'process.env.NODE_ENV': '"production"', 'import.meta': '{ "env":{} }' },
    loader: { '.svg': 'dataurl', '.png': 'dataurl', '.webp': 'dataurl' },
    outfile: join(profile, 'renderer.js')
  })
  await writeFile(
    join(profile, 'index.html'),
    '<!doctype html><body><div id="picker"></div><script src="renderer.js"></script>'
  )
  for (let i = 0; i < Number(process.env.PICKER_RUNS ?? 3); i++) {
    for (const mode of ['cold', 'restart']) {
      const app = await electron.launch({
        executablePath: createRequire(import.meta.url)('electron'),
        args: [join(profile, 'main.cjs')],
        env: { ...env, PICKER_ROUND: String(i) }
      })
      try {
        app.on('console', (msg) => {
          if (msg.type() === 'error') {
            console.error(msg.text())
          }
        })
        const page = await app.firstWindow({ timeout: 10000 })
        page.on('pageerror', (error) => console.error(error.message))
        const cdp = await page.context().newCDPSession(page)
        await cdp.send('Emulation.setDeviceMetricsOverride', {
          width: 960,
          height: 640,
          deviceScaleFactor: 1,
          mobile: false
        })
        await page.waitForFunction(() => typeof window.runPicker === 'function', null, {
          timeout: 5000
        })
        rows.push(...(await page.evaluate((phase) => window.runPicker(phase), mode)))
      } finally {
        await app.close()
      }
    }
  }
  const output = `${JSON.stringify(rows, null, 2)}\n`
  if (process.argv[2]) {
    await mkdir(dirname(process.argv[2]), { recursive: true })
    await writeFile(process.argv[2], output)
  }
  console.table(
    rows.map(({ name, firstCommit, firstFrame, hasRows, ...others }) => ({
      name,
      firstCommit,
      firstFrame,
      hasRows,
      ...Object.fromEntries(Object.entries(others).map(([k, v]) => [k, v.join(',')]))
    }))
  )
} finally {
  await rm(profile, { recursive: true, force: true })
}
