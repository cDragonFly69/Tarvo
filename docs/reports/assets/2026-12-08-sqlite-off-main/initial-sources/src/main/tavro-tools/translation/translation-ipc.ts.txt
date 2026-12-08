import { ipcMain, type IpcMainInvokeEvent } from 'electron'
import { z } from 'zod'
import { lazyZodSchema } from '../../../shared/schema/lazy-zod-schema'
import {
  incomingTranslationRequest,
  outgoingTranslationRequest,
  translationProfileInput,
  translationSource,
  translationText,
  type TranslationProgress,
  type TranslationProviderOption,
  type TranslationResult
} from '../../../shared/tavro-tools/chat-translation-contract'
import { listCcSwitchProviders, resolveCcSwitchProvider } from '../../cc-switch/cc-switch-provider'
import { isTrustedUIRenderer, sendToTrustedUIRenderer } from '../../ipc/ui'
import { getMainHttpClient } from '../../network/http-client'
import { openToolDatabase } from '../tavro-tool-db'
import { ChatTranslationService } from './chat-translation-service'
import { readCompletedTranslationReply } from './translation-journal-read'
import { translationProtocolForCcSwitch } from './translation-cc-switch-protocol'
import { TranslationStore } from './translation-store'

const flagRequest = lazyZodSchema(() =>
  z.strictObject({
    direction: z.enum(['outgoing', 'incoming']),
    enabled: z.boolean()
  })
)

function handle(
  channel: string,
  invoke: (event: IpcMainInvokeEvent, args: unknown) => unknown
): void {
  ipcMain.handle(`nativeChatTranslation:${channel}`, (event, args) => {
    if (!isTrustedUIRenderer(event.sender) || event.senderFrame !== event.sender.mainFrame) {
      throw new Error('翻译仅在 Tavro 桌面聊天中可用。')
    }
    return invoke(event, args)
  })
}

export function registerNativeChatTranslationHandlers(profileDirectory: string): void {
  let opening: Promise<ChatTranslationService> | undefined
  const service = () =>
    (opening ??= openToolDatabase(profileDirectory, 'chat-translation.sqlite')
      .then(
        ({ db }) =>
          new ChatTranslationService(new TranslationStore(db), {
            fetch: (url, options) => getMainHttpClient().fetch(url, options),
            resolveCcSwitch: (source) => {
              const provider = resolveCcSwitchProvider({
                app: source.app,
                providerId: source.id,
                model: source.model
              })
              return {
                baseUrl: provider.baseURL,
                model: provider.model,
                key: provider.key,
                protocol: translationProtocolForCcSwitch(provider.baseURL, provider.protocol),
                bearer: provider.bearer
              }
            }
          })
      )
      .catch((error: unknown) => {
        opening = undefined
        throw error
      }))

  const publish = (translation: ChatTranslationService) => {
    const state = translation.storage.state()
    sendToTrustedUIRenderer('nativeChatTranslation:changed', state)
    return state
  }

  const forward = (event: IpcMainInvokeEvent, id: string) => (text: string) => {
    if (!event.sender.isDestroyed() && event.senderFrame === event.sender.mainFrame) {
      event.sender.send('nativeChatTranslation:progress', {
        id,
        text
      } satisfies TranslationProgress)
    }
  }

  handle('state', async () => (await service()).storage.state())
  handle('setFlag', async (_event, raw) => {
    const { direction, enabled } = flagRequest.parse(raw)
    const translation = await service()
    translation.setFlags({ ...translation.storage.flags(), [direction]: enabled })
    return publish(translation)
  })
  handle('providers', (_event, raw): TranslationProviderOption[] => {
    const app = z.enum(['codex', 'claude']).parse(raw)
    return listCcSwitchProviders(app, undefined, 'client')
      .filter(({ authentication }) => authentication !== 'official')
      .map(({ id, name, models, unavailableReason }) => ({
        app,
        id,
        name,
        models: models.filter((model) => model.configured).map((model) => model.id),
        unavailableReason
      }))
  })
  handle('saveProfile', async (_event, raw) => {
    const translation = await service()
    translation.saveProfile(translationProfileInput.parse(raw))
    return publish(translation)
  })
  handle('selectSource', async (_event, raw) => {
    const translation = await service()
    translation.selectSource(translationSource.nullable().parse(raw))
    return publish(translation)
  })
  handle('outgoing', async (event, raw) => {
    const input = outgoingTranslationRequest.parse(raw)
    return (await service()).translate({
      ...input,
      direction: 'outgoing',
      progress: forward(event, input.id)
    })
  })
  handle('incoming', async (event, raw): Promise<TranslationResult> => {
    const input = incomingTranslationRequest.parse(raw)
    const translation = await service()
    if (!translation.storage.flags().incoming) {
      return { state: 'skipped' }
    }
    const text = await readCompletedTranslationReply(input)
    if (!text) {
      return { state: 'not-completed' }
    }
    const result = await translation.translate({
      id: input.id,
      text: translationText.parse(text),
      direction: 'incoming',
      progress: forward(event, input.id)
    })
    return result.state === 'translated' && (await readCompletedTranslationReply(input)) !== text
      ? { state: 'not-completed' }
      : result
  })
  handle('cancel', async (_event, raw) => (await service()).cancel(z.string().uuid().parse(raw)))
}
