import { ipcMain, type IpcMainInvokeEvent } from 'electron'
import { z } from 'zod'
import { lazyZodSchema } from '../../../shared/schema/lazy-zod-schema'
import {
  incomingTranslationRequest,
  localTranslationModelId,
  localTranslationSettingsPatch,
  outgoingTranslationRequest,
  translationMode,
  translationProfileInput,
  translationSource,
  translationText,
  type TranslationProgress,
  type TranslationProviderOption,
  type TranslationResult
} from '../../../shared/tavro-tools/chat-translation-contract'
import {
  listCcSwitchProvidersOffMain,
  resolveCcSwitchProviderOffMain
} from '../../cc-switch/cc-switch-route-worker-client'
import { isTrustedUIRenderer, sendToTrustedUIRenderer } from '../../ipc/ui'
import { getMainHttpClient } from '../../network/http-client'
import { openToolDatabase } from '../tavro-tool-db'
import { ChatTranslationService } from './chat-translation-service'
import { LocalTranslationManager } from './local-translation-manager'
import { readCompletedTranslationReply, waitForTranslationReply } from './translation-journal-read'
import { translationProtocolForCcSwitch } from './translation-cc-switch-protocol'
import { TranslationStore, TRANSLATION_SCHEMA } from './translation-store'
import { assertTavroToolAdmission, registerTavroToolShutdown } from '../tavro-tool-shutdown'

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
    assertTavroToolAdmission()
    if (!isTrustedUIRenderer(event.sender) || event.senderFrame !== event.sender.mainFrame) {
      throw new Error('翻译仅在 Tavro 桌面聊天中可用。')
    }
    return invoke(event, args)
  })
}

export function registerNativeChatTranslationHandlers(profileDirectory: string): void {
  let opening: Promise<ChatTranslationService> | undefined
  let closeDatabase: (() => Promise<void>) | undefined
  const localManager = new LocalTranslationManager({
    fetcher: (url, options) => getMainHttpClient().fetch(url, options),
    onStatusChange: (localStatus) => {
      if (!opening) {
        return
      }
      void opening
        .then((translation) => translation.storage.state(localStatus))
        .then((state) => {
          sendToTrustedUIRenderer('nativeChatTranslation:changed', state)
        })
        .catch(() => {})
    },
    onInstalled: async (modelId) => {
      const translation = await service()
      await translation.setMode('local')
      await translation.setLocalSettings({ modelId })
    }
  })
  const service = () =>
    (opening ??= Promise.resolve(
      openToolDatabase(profileDirectory, 'chat-translation.sqlite', TRANSLATION_SCHEMA)
    )
      .then(({ db }) => {
        closeDatabase = () => db.close()
        return new ChatTranslationService(new TranslationStore(db), {
          fetch: (url, options) => getMainHttpClient().fetch(url, options),
          resolveCcSwitch: async (source) => {
            const provider = await resolveCcSwitchProviderOffMain({
              app: source.app,
              providerId: source.id,
              model: source.model
            })
            return {
              baseUrl: provider.baseURL,
              model: provider.model,
              key: provider.key,
              protocol: translationProtocolForCcSwitch(provider.baseURL, provider.protocol),
              bearer: provider.bearer,
              customHeaders: provider.customHeaders
            }
          },
          resolveLocal: (settings, signal) => localManager.resolveProviderConfig(settings, signal),
          localStatus: () => localManager.status(),
          beginLocalRequest: () => localManager.beginTranslationRequest(),
          endLocalRequest: () => localManager.endTranslationRequest(),
          onLocalSettingsChanged: (settings) => {
            localManager.configureIdleSleep(settings.idleSleepEnabled, settings.idleSleepMinutes)
          },
          shutdownLocal: () => localManager.shutdown()
        })
      })
      .catch((error: unknown) => {
        opening = undefined
        throw error
      }))

  registerTavroToolShutdown('translation', async () => {
    const translation = await opening
    try {
      await (translation ? translation.shutdown() : localManager.shutdown())
    } finally {
      await closeDatabase?.()
    }
  })

  const publish = async (translation: ChatTranslationService) => {
    const state = await translation.state()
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

  handle('state', async () => (await service()).state())
  handle('setFlag', async (_event, raw) => {
    const { direction, enabled } = flagRequest.parse(raw)
    const translation = await service()
    await translation.setFlag(direction, enabled)
    return publish(translation)
  })
  handle('setMode', async (_event, raw) => {
    const mode = translationMode.parse(raw)
    const translation = await service()
    await translation.setMode(mode)
    return publish(translation)
  })
  handle('setLocalSettings', async (_event, raw) => {
    const patch = localTranslationSettingsPatch.parse(raw)
    const translation = await service()
    await translation.setLocalSettings(patch)
    return publish(translation)
  })
  handle('installLocalModel', async (_event, raw) => {
    const modelId = localTranslationModelId.parse(raw)
    const translation = await service()
    await localManager.install(modelId)
    return publish(translation)
  })
  handle('cancelLocalInstall', async () => {
    const translation = await service()
    localManager.cancelInstall()
    return publish(translation)
  })
  handle('removeLocalModel', async (_event, raw) => {
    const modelId = localTranslationModelId.parse(raw)
    const translation = await service()
    await localManager.removeModel(modelId)
    return publish(translation)
  })
  handle('providers', async (_event, raw): Promise<TranslationProviderOption[]> => {
    const app = z.enum(['codex', 'claude']).parse(raw)
    return (await listCcSwitchProvidersOffMain(app, 'client'))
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
    await translation.saveProfile(translationProfileInput.parse(raw))
    return publish(translation)
  })
  handle('selectSource', async (_event, raw) => {
    const translation = await service()
    await translation.selectSource(translationSource.nullable().parse(raw))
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
    const text = await waitForTranslationReply(input)
    if (!text) {
      return { state: 'not-completed' }
    }
    const result = await translation.translate({
      id: input.id,
      manual: input.manual,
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
