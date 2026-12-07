import { app, BrowserWindow, ipcMain, type IpcMainInvokeEvent } from 'electron'
import { z } from 'zod'
import { lazyZodSchema } from '../../shared/schema/lazy-zod-schema'
import { imageStudioStartInput } from '../../shared/dravion-tools/image-studio-contract'
import {
  knowledgeCardId,
  knowledgeSaveInput,
  knowledgeSearchInput
} from '../../shared/dravion-tools/knowledge-contract'
import type { GlobalSettings } from '../../shared/settings/global-settings-types'
import type { CodexAccountService } from '../codex-accounts/service'
import { showSingleFlightOpenDialog } from '../ipc/dialogs/single-flight-open-dialog'
import { isTrustedUIRenderer } from '../ipc/ui'
import SyncDatabase from '../sqlite/sync-database'
import { openToolDatabase } from './dravion-tool-db'
import { probeStudioAccount } from './image-studio/codex-image-account'
import { runCodexStudioImage } from './image-studio/codex-image-run'
import { ImageStudio } from './image-studio/image-studio'
import { ImageStudioStore } from './image-studio/image-studio-store'
import { KnowledgeStore } from './knowledge/knowledge-store'
import {
  imageApiProfileInput,
  imageApiProfileRef,
  type ImageApiProviders
} from '../../shared/dravion-tools/image-api-contract'
import { ImageApiStore } from './image-studio/image-api-store'
import { runApiStudioImage } from './image-studio/image-api-transport'
import { getMainHttpClient } from '../network/http-client'
import { listCcSwitchProviders, resolveCcSwitchProvider } from '../cc-switch/cc-switch-provider'
import { importLegacyKnowledge } from './knowledge/legacy-knowledge-import'

const knowledgeEntry = lazyZodSchema(() =>
  z.strictObject({
    cardId: knowledgeCardId,
    entryId: z.string().min(1).max(200)
  })
)
const imageEntry = lazyZodSchema(() =>
  z.strictObject({
    jobId: z.string().uuid(),
    imageId: z.string().uuid(),
    revision: z.string().regex(/^[a-f0-9]{64}$/)
  })
)

function handle(
  channel: string,
  invoke: (event: IpcMainInvokeEvent, args: unknown) => unknown
): void {
  ipcMain.handle(`dravionTools:${channel}`, (event, args: unknown) => {
    if (!isTrustedUIRenderer(event.sender) || event.senderFrame !== event.sender.mainFrame) {
      throw new Error('此工具仅在 Tavro 桌面工作区可用。')
    }
    return invoke(event, args)
  })
}

export function registerDravionToolHandlers(
  profileDirectory: string,
  codexAccounts: Pick<CodexAccountService, 'listAccounts'>,
  getSettings: () => GlobalSettings
): void {
  let openingKnowledge: Promise<{ store: KnowledgeStore; path: string }> | undefined
  let openingStudio: Promise<{ studio: ImageStudio; apis: ImageApiStore }> | undefined
  const knowledge = () =>
    (openingKnowledge ??= openToolDatabase(profileDirectory, 'knowledge.sqlite')
      .then(({ db, path }) => ({ store: new KnowledgeStore(db), path }))
      .catch((error: unknown) => {
        openingKnowledge = undefined
        throw error
      }))
  const studio = () =>
    (openingStudio ??= openToolDatabase(profileDirectory, 'image-studio.sqlite')
      .then(({ db, root }) => {
        const apis = new ImageApiStore(db, ({ kind: _kind, ...route }) =>
          resolveCcSwitchProvider(route)
        )
        return {
          apis,
          studio: new ImageStudio(new ImageStudioStore(db), root, {
            resolveApi: (ref, model) => {
              const saved = apis.resolve(ref)
              const config = { ...saved, model: model ?? saved.model }
              return {
                name: `${config.name} · ${config.model}`,
                run: (prompt, signal) =>
                  runApiStudioImage(getMainHttpClient().fetch, config, prompt, signal)
              }
            },
            listAccounts: () => codexAccounts.listAccounts(),
            probe: (account, cwd) => probeStudioAccount(account, getSettings(), cwd),
            run: (input) => runCodexStudioImage({ ...input, settings: getSettings() })
          })
        }
      })
      .catch((error: unknown) => {
        openingStudio = undefined
        throw error
      }))
  app.on('will-quit', () => {
    void openingStudio?.then(
      ({ studio }) => studio.shutdown(),
      () => {}
    )
  })

  handle('knowledgeSearch', async (_event, raw) =>
    (await knowledge()).store.search(knowledgeSearchInput.parse(raw))
  )
  handle('knowledgeRead', async (_event, raw) =>
    (await knowledge()).store.read(knowledgeCardId.parse(raw))
  )
  handle('knowledgeSave', async (_event, raw) =>
    (await knowledge()).store.save(knowledgeSaveInput.parse(raw))
  )
  handle('knowledgeSource', async (_event, raw) => {
    const { cardId, entryId } = knowledgeEntry.parse(raw)
    return (await knowledge()).store.source(cardId, entryId)
  })
  handle('knowledgeRevision', async (_event, raw) => {
    const { cardId, entryId } = knowledgeEntry.parse(raw)
    return (await knowledge()).store.revision(cardId, entryId)
  })
  handle('knowledgeImport', async (event) => {
    const result = await showSingleFlightOpenDialog(
      {
        title: '选择旧版 Tavro 知识库索引',
        properties: ['openFile'],
        filters: [{ name: 'SQLite', extensions: ['sqlite'] }]
      },
      BrowserWindow.fromWebContents(event.sender)
    )
    if (result.canceled || !result.filePaths[0]) {
      return null
    }
    const { path } = await knowledge()
    const target = new SyncDatabase(path, { fileMustExist: true, timeout: 0 })
    try {
      return await importLegacyKnowledge(result.filePaths[0], target)
    } finally {
      target.close()
    }
  })

  handle('imageApiProfiles', async () => (await studio()).apis.list())
  handle('imageApiSave', async (_event, raw) =>
    (await studio()).apis.save(imageApiProfileInput.parse(raw))
  )
  handle('imageApiDelete', async (_event, raw) =>
    (await studio()).apis.remove(imageApiProfileRef.parse(raw))
  )
  handle('imageApiProviders', (): ImageApiProviders => {
    const providers: ImageApiProviders['providers'] = []
    let error: string | undefined
    for (const app of ['codex', 'claude'] as const) {
      try {
        for (const provider of listCcSwitchProviders(app)) {
          const model = provider.models[0]?.id
          if (provider.authentication !== 'api' || provider.unavailableReason || !model) {
            continue
          }
          const resolved = resolveCcSwitchProvider({ app, providerId: provider.id, model })
          if (resolved.protocol === 'anthropic') {
            continue
          }
          providers.push({
            name: `${provider.name} · ${app}`,
            credential: { kind: 'cc-switch', app, providerId: provider.id, model }
          })
        }
      } catch {
        error = '无法完整读取本机 CC Switch API 配置。可以手动添加 API。'
      }
    }
    return { providers, ...(error ? { error } : {}) }
  })
  handle('imageAccounts', async () => (await studio()).studio.accounts())
  handle('imageJobs', async () => (await studio()).studio.list())
  handle('imageStart', async (_event, raw) =>
    (await studio()).studio.start(imageStudioStartInput.parse(raw))
  )
  handle('imageCancel', async (_event, raw) =>
    (await studio()).studio.cancel(z.string().uuid().parse(raw))
  )
  handle('imageFile', async (_event, raw) => {
    const { jobId, imageId, revision } = imageEntry.parse(raw)
    return (await studio()).studio.file(jobId, imageId, revision)
  })
}
