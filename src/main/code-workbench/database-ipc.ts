import { dialog, ipcMain, type IpcMainInvokeEvent, type WebContents } from 'electron'
import { randomUUID } from 'node:crypto'
import { basename } from 'node:path'
import { spawnWorkerThread } from '../worker-threads/worker-thread-spawn'
import { isTrustedUIRenderer } from '../ipc/ui'
import {
  currentWorkerEntryLayout,
  resolveWorkerThreadEntryPath
} from '../worker-threads/worker-thread-entry-path'
import type { Connection, Result } from '../../shared/code-workbench/database'
import type { Query } from './database-query'
function authorize(event: IpcMainInvokeEvent) {
  if (
    !event.senderFrame ||
    event.senderFrame !== event.sender.mainFrame ||
    !isTrustedUIRenderer(event.sender)
  ) {
    throw new Error('Untrusted database request')
  }
  return event.sender
}
async function run(query: Query) {
  const worker = spawnWorkerThread(
    resolveWorkerThreadEntryPath(currentWorkerEntryLayout(__dirname), 'database-worker-entry.js'),
    {
      name: 'tavro-code-database',
      workerData: query,
      resourceLimits: { maxOldGenerationSizeMb: 128 }
    }
  )
  const failure = new Error('Database query failed')
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    return await new Promise<Result>((resolve, reject) => {
      timer = setTimeout(() => reject(failure), 12000)
      worker.once('message', (data: Result | null) => (data ? resolve(data) : reject(failure)))
      worker.once('error', () => reject(failure))
      worker.once('exit', () => reject(failure))
    })
  } finally {
    clearTimeout(timer)
    await worker.terminate()
  }
}
export function registerDatabaseHandlers() {
  const selections = new WeakMap<WebContents, { id: string; file: string }>()
  const busy = new WeakSet<WebContents>()
  ipcMain.handle('tcode:pickDatabase', async (event) => {
    const owner = authorize(event)
    const { filePaths } = await dialog.showOpenDialog({
      properties: ['openFile'],
      filters: [{ name: 'SQLite', extensions: ['db', 'sqlite', 'sqlite3', 'db3'] }]
    })
    const file = filePaths[0]
    if (!file) {
      return null
    }
    const id = randomUUID()
    selections.set(owner, { id, file })
    return { id, name: basename(file) }
  })
  ipcMain.handle('tcode:query', async (event, connection: Connection, sql: string) => {
    const owner = authorize(event)
    const selection = selections.get(owner)
    if (
      !connection ||
      busy.has(owner) ||
      typeof sql !== 'string' ||
      sql.length > 65536 ||
      (connection.driver === 'sqlite' && (!selection || selection.id !== connection.id))
    ) {
      throw new Error('Invalid database request')
    }
    busy.add(owner)
    try {
      return await run({
        connection,
        sql,
        file: connection.driver === 'sqlite' ? selection?.file : undefined
      })
    } finally {
      busy.delete(owner)
    }
  })
}
