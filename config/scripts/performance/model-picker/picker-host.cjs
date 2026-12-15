const { app, BrowserWindow, ipcMain } = require('electron')
const { join } = require('node:path')
const { createServer } = require('node:http')
const { DatabaseSync } = require('node:sqlite')
const { randomUUID } = require('node:crypto')
const { spawnWorkerThread } = require('../../../../src/main/worker-threads/worker-thread-spawn')
const {
  CcSwitchRouteWorkerClient
} = require('../../../../src/main/cc-switch/cc-switch-route-worker-client')
const {
  createCcSwitchModelCatalog
} = require('../../../../src/main/cc-switch/cc-switch-model-catalog')
const {
  RustQuotaCatalogClient
} = require('../../../../src/main/rate-limits/rust-quota-catalog-process')

if (process.env.TAVRO_BACKGROUND_LAUNCH !== '1') {
  throw new Error('Hidden window required')
}
if (process.platform === 'darwin') {
  app.setActivationPolicy('prohibited')
}
app.setPath('userData', __dirname)
app.commandLine.appendSwitch('disable-renderer-backgrounding')
const base = join(__dirname, process.env.PICKER_ROUND)
const file = `${base}.db`
const db = new DatabaseSync(file)
db.exec(
  'CREATE TABLE IF NOT EXISTS providers (id TEXT, app_type TEXT, name TEXT, is_current INTEGER, sort_index INTEGER, created_at INTEGER, settings_config TEXT, category TEXT, PRIMARY KEY(id,app_type))'
)
for (const name of ['alpha', 'beta', 'gamma']) {
  db.prepare('INSERT OR IGNORE INTO providers VALUES(?,?,?,?,?,?,?,?)').run(
    name,
    'claude',
    name,
    Number(name === 'alpha'),
    1,
    1,
    JSON.stringify({
      env: { ANTHROPIC_API_KEY: randomUUID(), ANTHROPIC_BASE_URL: `https://${name}.invalid` }
    }),
    null
  )
}
db.close()
const worker = new CcSwitchRouteWorkerClient(() =>
  spawnWorkerThread(join(__dirname, 'reader.cjs'), { name: 'picker-reader' })
)
const server = createServer((request, response) => {
  setTimeout(
    () => {
      response.setHeader('Content-Type', 'application/json')
      response.end(
        JSON.stringify({
          data: Array.from({ length: 8 }, (_, i) => ({
            id: `gpt-${request.url.split('/')[1]}-${i}`
          }))
        })
      )
    },
    Number(process.env.PICKER_DELAY_MS ?? 120)
  )
})
let timings = {}
async function time(name, work) {
  const start = performance.now()
  try {
    return await work()
  } finally {
    ;(timings[name] ??= []).push(+(performance.now() - start).toFixed(2))
  }
}
const request = RustQuotaCatalogClient.prototype.request
RustQuotaCatalogClient.prototype.request = function (...args) {
  return time('rust', () => request.apply(this, args))
}
const resolve = (input) => time('resolve', () => worker.modelCatalogSource(input, file))
const http = () => ({
  fetch: (url) =>
    time('http', () =>
      fetch(
        `http://127.0.0.1:${server.address().port}/${
          new URL(url).hostname.split('.')[0]
        }${new URL(url).pathname}`
      )
    )
})
const catalog =
  process.env.PICKER_BASELINE === '1'
    ? createCcSwitchModelCatalog(resolve, http)
    : createCcSwitchModelCatalog(base, resolve, http)
const now = Date.now
let elapsed = 0
Date.now = () => now() + elapsed
ipcMain.handle('ccSwitch:list', (_event, client) =>
  time('list', () => {
    const rows = worker.providers(client, 'shared', file)
    return typeof catalog === 'function' ? rows : catalog.withSnapshots(rows)
  })
)
ipcMain.handle('ccSwitch:accounts', () =>
  time('accounts', () =>
    ['one', 'two'].map((name) => ({
      id: `account:${name}`,
      name,
      current: false,
      subscription: true,
      authentication: 'official',
      models: [{ id: `gpt-${name}-0`, label: `gpt-${name}-0`, reasoningLevels: [] }]
    }))
  )
)
ipcMain.handle('ccSwitch:models', (_event, input) =>
  time('main', () => (typeof catalog === 'function' ? catalog(input) : catalog.models(input)))
)
ipcMain.handle('advance', (_event, delta) => {
  elapsed += delta
})
ipcMain.handle('metrics', () => {
  const result = timings
  timings = {}
  return result
})
app.whenReady().then(() => {
  server.listen(0, '127.0.0.1', () => {
    const win = new BrowserWindow({
      width: 960,
      height: 640,
      show: false,
      focusable: false,
      webPreferences: { preload: join(__dirname, 'preload.cjs'), backgroundThrottling: false }
    })
    void win.loadFile(join(__dirname, 'index.html'))
  })
})
app.on('before-quit', () => {
  server.close()
  void worker.dispose()
})
