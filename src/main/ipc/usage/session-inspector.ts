import { ipcMain } from 'electron'
import { readSessionInspector } from '../../usage/session-inspector-client'
import type { SessionInspectorQuery } from '../../../shared/session-inspector/session-inspector-types'

function isQuery(value: unknown): value is SessionInspectorQuery {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

export function registerSessionInspectorHandlers(): void {
  ipcMain.handle('usage:getSessionInspector', async (_event, query: unknown) => {
    if (!isQuery(query)) {
      return readSessionInspector({})
    }
    return readSessionInspector(query)
  })
}
