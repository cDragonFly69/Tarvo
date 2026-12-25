import { BrowserWindow, ipcMain } from 'electron'
import { readSessionInspector } from '../../usage/session-inspector-client'
import {
  EMPTY_SESSION_INSPECTOR,
  type SessionInspectorQuery
} from '../../../shared/session-inspector/session-inspector-types'

const CHANNEL = 'usage:getSessionInspector'

function isQuery(value: unknown): value is SessionInspectorQuery {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

export function registerSessionInspectorHandlers(): void {
  ipcMain.removeHandler(CHANNEL)
  ipcMain.handle(CHANNEL, async (event, query: unknown) => {
    const senderWindow = BrowserWindow.fromWebContents(event.sender)
    if (!senderWindow || senderWindow.isDestroyed()) {
      return { ...EMPTY_SESSION_INSPECTOR, notice: 'unauthorized' }
    }
    if (!isQuery(query)) {
      return readSessionInspector({})
    }
    return readSessionInspector(query)
  })
}
