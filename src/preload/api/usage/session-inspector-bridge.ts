import { ipcRenderer } from 'electron'
import type { PreloadApi } from '../../api-types'
import type {
  SessionInspectorQuery,
  SessionInspectorReport
} from '../../../shared/session-inspector/session-inspector-types'

export const sessionInspectorApi = {
  getSessionInspector: (query: SessionInspectorQuery): Promise<SessionInspectorReport> =>
    ipcRenderer.invoke('usage:getSessionInspector', query)
} satisfies PreloadApi['sessionInspector']
