import { mkdir, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { app, BrowserWindow, ipcMain, nativeImage, shell, type IpcMainInvokeEvent } from 'electron'
import { z } from 'zod'
import { lazyZodSchema } from '../../shared/schema/lazy-zod-schema'
import { imageStudioStartInput } from '../../shared/tavro-tools/image-studio-contract'
import {
  knowledgeCardId,
  knowledgeSaveInput,
  knowledgeSearchInput
} from '../../shared/tavro-tools/knowledge-contract'
import type { GlobalSettings } from '../../shared/settings/global-settings-types'
import type { CodexAccountService } from '../codex-accounts/service'
import { showSingleFlightOpenDialog } from '../ipc/dialogs/single-flight-open-dialog'
import { isTrustedUIRenderer } from '../ipc/ui'
import { resolveRustRuntimePath } from '../rust-runtime/rust-runtime-path'
import { writeClipboardPng } from '../window/clipboard/clipboard-formats'
import { openToolDatabase } from './tavro-tool-db'
import { privateToolDirectory } from './tavro-tool-files'
import { probeStudioAccount } from './image-studio/codex-image-account'
import { runCodexStudioImage } from './image-studio/codex-image-run'
import {
  listAntigravityStudioAccounts,
  runAntigravityStudioImage
} from './image-studio/antigravity-image-run'
import { ImageStudio } from './image-studio/image-studio'
import { ImageStudioStore } from './image-studio/image-studio-store'
import { RustKnowledgeRuntime } from './knowledge/rust-knowledge-runtime'
import {
  imageApiProfileInput,
  imageApiProfileRef,
  type ImageApiFormat,
  type ImageApiProviders
} from '../../shared/tavro-tools/image-api-contract'
import { ImageApiStore } from './image-studio/image-api-store'
import { runApiStudioImage } from './image-studio/image-api-transport'
import { getMainHttpClient } from '../network/http-client'
import { listCcSwitchProviders, resolveCcSwitchProvider } from '../cc-switch/cc-switch-provider'
import {
  autoImportLegacyKnowledgeIfEmpty,
  discoverLegacyKnowledgeCandidates
} from './knowledge/legacy-knowledge-discovery'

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
  ipcMain.handle(`tavroTools:${channel}`, (event, args: unknown) => {
    if (!isTrustedUIRenderer(event.sender) || event.senderFrame !== event.sender.mainFrame) {
      throw new Error('此工具仅在 Tavro 桌面工作区可用。')
    }
    return invoke(event, args)
  })
}

function inferDefaultImageFormat(baseUrl: string, model: string): ImageApiFormat {
  const lowerUrl = baseUrl.toLowerCase()
  const lowerModel = model.toLowerCase()
  if (lowerUrl.includes('generativelanguage.googleapis.com')) {
    return lowerModel.includes('imagen') ? 'gemini-imagen' : 'gemini-generate'
  }
  if (lowerModel.startsWith('gpt-image')) {
    return 'gpt-image'
  }
  if (lowerModel.includes('gemini') && lowerModel.includes('image')) {
    return 'openai-chat-image'
  }
  return 'openai-compatible'
}

export function registerTavroToolHandlers(
  profileDirectory: string,
  codexAccounts: Pick<CodexAccountService, 'listAccounts'>,
  getSettings: () => GlobalSettings
): void {
  let openingKnowledge: Promise<{ runtime: RustKnowledgeRuntime; path: string }> | undefined
  let openingStudio: Promise<{ studio: ImageStudio; apis: ImageApiStore }> | undefined
  const knowledge = async (): Promise<{ runtime: RustKnowledgeRuntime; path: string }> => {
    if (openingKnowledge) {
      const existing = await openingKnowledge
      if (existing.runtime.isAlive()) {
        return existing
      }
      openingKnowledge = undefined
    }
    const created = privateToolDirectory(join(profileDirectory, 'tavro-tools'))
      .then(async (root) => {
        const path = join(root, 'knowledge.sqlite')
        const runtime = new RustKnowledgeRuntime({
          executable: resolveRustRuntimePath(),
          database: path
        })
        await autoImportLegacyKnowledgeIfEmpty(runtime, root, app.getPath('appData')).catch(
          (error: unknown) => {
            console.warn('[tavro-tools] auto-import legacy knowledge skipped:', error)
          }
        )
        return { runtime, path }
      })
      .catch((error: unknown) => {
        if (openingKnowledge === created) {
          openingKnowledge = undefined
        }
        throw error
      })
    openingKnowledge = created
    return created
  }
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
                run: (prompt, signal, options) =>
                  runApiStudioImage(getMainHttpClient().fetch, config, prompt, signal, options)
              }
            },
            resolveCcSwitch: (source, model) => {
              if (source.credential.kind !== 'cc-switch') {
                throw new Error('不支持的 API 渠道凭据类型。')
              }
              const effectiveModel = model ?? source.credential.model
              const resolved = resolveCcSwitchProvider({
                app: source.credential.app,
                providerId: source.credential.providerId,
                model: effectiveModel
              })
              const format =
                source.format ?? inferDefaultImageFormat(resolved.baseURL, effectiveModel)
              const config = {
                name: source.name,
                model: effectiveModel,
                format,
                baseUrl: resolved.baseURL,
                key: resolved.key
              }
              return {
                name: `${config.name} · ${config.model}`,
                run: (prompt, signal, options) =>
                  runApiStudioImage(getMainHttpClient().fetch, config, prompt, signal, options)
              }
            },
            listAccounts: () => codexAccounts.listAccounts(),
            listAntigravityAccounts: () => listAntigravityStudioAccounts(),
            probe: (account, cwd) => probeStudioAccount(account, getSettings(), cwd),
            run: (input) => runCodexStudioImage({ ...input, settings: getSettings() }),
            runAntigravity: (input) => runAntigravityStudioImage(input)
          })
        }
      })
      .catch((error: unknown) => {
        openingStudio = undefined
        throw error
      }))
  app.on('will-quit', () => {
    void openingKnowledge?.then(
      ({ runtime }) => runtime.close(),
      () => {}
    )
    void openingStudio?.then(
      ({ studio }) => studio.shutdown(),
      () => {}
    )
  })

  handle('knowledgeSearch', async (_event, raw) =>
    (await knowledge()).runtime.search(knowledgeSearchInput.parse(raw))
  )
  handle('knowledgeRead', async (_event, raw) =>
    (await knowledge()).runtime.read(knowledgeCardId.parse(raw))
  )
  handle('knowledgeSave', async (_event, raw) =>
    (await knowledge()).runtime.save(knowledgeSaveInput.parse(raw))
  )
  handle('knowledgeSource', async (_event, raw) => {
    const { cardId, entryId } = knowledgeEntry.parse(raw)
    return (await knowledge()).runtime.source(cardId, entryId)
  })
  handle('knowledgeRevision', async (_event, raw) => {
    const { cardId, entryId } = knowledgeEntry.parse(raw)
    return (await knowledge()).runtime.revision(cardId, entryId)
  })
  handle('knowledgeImport', async (event) => {
    const candidates = await discoverLegacyKnowledgeCandidates(app.getPath('appData')).catch(
      () => []
    )
    const result = await showSingleFlightOpenDialog(
      {
        title: '选择旧版 Tavro 知识库索引',
        ...(candidates[0] ? { defaultPath: dirname(candidates[0]) } : {}),
        properties: ['openFile'],
        filters: [{ name: 'SQLite', extensions: ['sqlite'] }]
      },
      BrowserWindow.fromWebContents(event.sender)
    )
    if (result.canceled || !result.filePaths[0]) {
      return null
    }
    return (await knowledge()).runtime.importLegacy(result.filePaths[0])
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
        for (const provider of listCcSwitchProviders(app, undefined, 'client')) {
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
            baseUrl: resolved.baseURL,
            models: provider.models.map((entry) => entry.id),
            defaultFormat: inferDefaultImageFormat(resolved.baseURL, model),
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
  handle('imageDeleteJob', async (_event, raw) =>
    (await studio()).studio.deleteJob(z.string().uuid().parse(raw))
  )
  handle('imageFile', async (_event, raw) => {
    const { jobId, imageId, revision } = imageEntry.parse(raw)
    return (await studio()).studio.file(jobId, imageId, revision)
  })
  handle('imageCopyToClipboard', async (_event, raw) => {
    const { jobId, imageId, revision } = imageEntry.parse(raw)
    const { bytes } = (await studio()).studio.file(jobId, imageId, revision)
    const img = nativeImage.createFromBuffer(Buffer.from(bytes))
    if (img.isEmpty()) {
      throw new Error('无法解码图片到剪贴板。')
    }
    await writeClipboardPng(img.toPNG())
  })
  handle('imageRevealInFinder', async (_event, raw) => {
    const { jobId, imageId, revision } = imageEntry.parse(raw)
    const { bytes, mime } = (await studio()).studio.file(jobId, imageId, revision)
    const ext = mime === 'image/jpeg' ? 'jpg' : mime === 'image/webp' ? 'webp' : 'png'
    const dir = join(app.getPath('downloads'), 'Tavro-Images')
    await mkdir(dir, { recursive: true })
    const filePath = join(dir, `tavro-${imageId.slice(0, 8)}.${ext}`)
    await writeFile(filePath, bytes)
    shell.showItemInFolder(filePath)
    return filePath
  })
}
