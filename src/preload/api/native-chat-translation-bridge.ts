import { ipcRenderer, type IpcRendererEvent } from 'electron'
import type {
  IncomingTranslationRequest,
  OutgoingTranslationRequest,
  TranslationFlags,
  TranslationProfileInput,
  TranslationProgress,
  TranslationProviderOption,
  TranslationResult,
  TranslationSource,
  TranslationState
} from '../../shared/tavro-tools/chat-translation-contract'

export type NativeChatTranslationApi = {
  state: () => Promise<TranslationState>
  setFlag: (direction: keyof TranslationFlags, enabled: boolean) => Promise<TranslationState>
  providers: (app: 'codex' | 'claude') => Promise<TranslationProviderOption[]>
  saveProfile: (input: TranslationProfileInput) => Promise<TranslationState>
  selectSource: (source: TranslationSource | null) => Promise<TranslationState>
  outgoing: (input: OutgoingTranslationRequest) => Promise<TranslationResult>
  incoming: (input: IncomingTranslationRequest) => Promise<TranslationResult>
  cancel: (id: string) => Promise<void>
  onChanged: (listener: (state: TranslationState) => void) => () => void
  onProgress: (listener: (progress: TranslationProgress) => void) => () => void
}

function listen<T>(event: string, listener: (value: T) => void): () => void {
  const channel = `nativeChatTranslation:${event}`
  const receive = (_event: IpcRendererEvent, value: T): void => listener(value)
  ipcRenderer.on(channel, receive)
  return () => ipcRenderer.removeListener(channel, receive)
}

export const nativeChatTranslationApi: NativeChatTranslationApi = {
  state: () => ipcRenderer.invoke('nativeChatTranslation:state'),
  setFlag: (direction, enabled) =>
    ipcRenderer.invoke('nativeChatTranslation:setFlag', { direction, enabled }),
  providers: (app) => ipcRenderer.invoke('nativeChatTranslation:providers', app),
  saveProfile: (input) => ipcRenderer.invoke('nativeChatTranslation:saveProfile', input),
  selectSource: (source) => ipcRenderer.invoke('nativeChatTranslation:selectSource', source),
  outgoing: (input) => ipcRenderer.invoke('nativeChatTranslation:outgoing', input),
  incoming: (input) => ipcRenderer.invoke('nativeChatTranslation:incoming', input),
  cancel: (id) => ipcRenderer.invoke('nativeChatTranslation:cancel', id),
  onChanged: (listener) => listen('changed', listener),
  onProgress: (listener) => listen('progress', listener)
}
