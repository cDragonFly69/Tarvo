import { access, constants as fsConstants, rm } from 'node:fs/promises'
import { join } from 'node:path'
import type {
  LocalTranslationInstallState,
  LocalTranslationModelId,
  LocalTranslationRuntimeStatus,
  LocalTranslationSettings
} from '../../../shared/tavro-tools/chat-translation-contract'
import { assertRegularToolFile, privateToolDirectory } from '../tavro-tool-files'
import {
  defaultLocalTranslationDataRoot,
  LOCAL_TRANSLATION_ENGINE_URLS_DARWIN_ARM64,
  LOCAL_TRANSLATION_MODEL_SPECS,
  localTranslationEngineBinaryPath,
  localTranslationEngineDirectory,
  localTranslationModelFilePath
} from './local-translation-catalog'
import {
  downloadWithMirrors,
  extractLocalEngineArchive,
  resolveDefaultFetcher,
  verifyGgufFile
} from './local-translation-downloader'
import { LocalTranslationRuntime, type LocalRuntimePorts } from './local-translation-runtime'
import type { TranslationProviderConfig } from './translation-transport'

export type LocalTranslationManagerPorts = {
  dataRoot?: string
  fetcher?: typeof fetch
  runtime?: LocalTranslationRuntime
  runtimePorts?: LocalRuntimePorts
  platform?: NodeJS.Platform
  arch?: string
  envServerPath?: string | undefined
  onStatusChange?: (status: LocalTranslationRuntimeStatus) => void
  onInstalled?: (modelId: LocalTranslationModelId) => Promise<void>
}

const ALL_MODEL_IDS: readonly LocalTranslationModelId[] = [
  'qwen2.5-3b',
  'qwen2.5-1.5b',
  'qwen2.5-7b'
]

async function isExecutableRegularFile(filePath: string): Promise<boolean> {
  try {
    await assertRegularToolFile(filePath)
    await access(filePath, fsConstants.X_OK)
    return true
  } catch {
    return false
  }
}

export class LocalTranslationManager {
  readonly dataRoot: string
  readonly runtime: LocalTranslationRuntime
  private installState: LocalTranslationInstallState = { status: 'idle' }
  private installController: AbortController | null = null
  private installPromise: Promise<void> | null = null

  constructor(private readonly ports: LocalTranslationManagerPorts = {}) {
    this.dataRoot = ports.dataRoot ?? defaultLocalTranslationDataRoot()
    this.runtime =
      ports.runtime ??
      new LocalTranslationRuntime({
        ...ports.runtimePorts,
        onStateChange: (snap) => {
          ports.runtimePorts?.onStateChange?.(snap)
          void this.emitStatus()
        }
      })
  }

  async resolveEngineBinary(): Promise<string | null> {
    const envPath =
      this.ports.envServerPath !== undefined
        ? this.ports.envServerPath
        : process.env.TAVRO_LOCAL_TRANSLATION_SERVER_PATH
    if (envPath && (await isExecutableRegularFile(envPath))) {
      return envPath
    }
    const managed = localTranslationEngineBinaryPath(this.dataRoot)
    if (await isExecutableRegularFile(managed)) {
      return managed
    }
    const systemCandidates = ['/opt/homebrew/bin/llama-server', '/usr/local/bin/llama-server']
    for (const candidate of systemCandidates) {
      if (await isExecutableRegularFile(candidate)) {
        return candidate
      }
    }
    return null
  }

  async listInstalledModels(): Promise<LocalTranslationModelId[]> {
    const installed: LocalTranslationModelId[] = []
    for (const id of ALL_MODEL_IDS) {
      const spec = LOCAL_TRANSLATION_MODEL_SPECS[id]
      const filePath = localTranslationModelFilePath(this.dataRoot, id)
      if (await verifyGgufFile(filePath, spec.minBytes)) {
        installed.push(id)
      }
    }
    return installed
  }

  async status(
    installStateOverride?: LocalTranslationInstallState
  ): Promise<LocalTranslationRuntimeStatus> {
    const installState = installStateOverride ?? this.installState
    const [installedModels, engineBinary] = await Promise.all([
      this.listInstalledModels(),
      this.resolveEngineBinary()
    ])
    const snap = this.runtime.snapshot()
    return {
      installedModels,
      engineInstalled: engineBinary !== null,
      runtimeState: snap.runtimeState,
      activeModelId: snap.activeModelId,
      installState
    }
  }

  async install(modelId: LocalTranslationModelId): Promise<void> {
    if (this.installPromise) {
      throw new Error('正在安装本机翻译模型，请稍候。')
    }
    const controller = new AbortController()
    this.installController = controller
    const run = this.performInstall(modelId, controller.signal)
    this.installPromise = run
    try {
      await run
    } finally {
      if (this.installController === controller) {
        this.installController = null
      }
      if (this.installPromise === run) {
        this.installPromise = null
      }
    }
  }

  cancelInstall(): void {
    if (!this.installController) {
      return
    }
    this.installController.abort(new Error('已取消安装。'))
    this.setInstallState({ status: 'idle' })
  }

  async removeModel(modelId: LocalTranslationModelId): Promise<void> {
    if (this.installPromise) {
      throw new Error('正在安装中，请先取消后再清理。')
    }
    if (this.runtime.snapshot().activeModelId === modelId) {
      await this.runtime.stop()
    }
    const filePath = localTranslationModelFilePath(this.dataRoot, modelId)
    await rm(filePath, { force: true })
    await rm(`${filePath}.partial`, { force: true })
    if (this.installState.status === 'error' && this.installState.modelId === modelId) {
      this.installState = { status: 'idle' }
    }
    await this.emitStatus()
  }

  configureIdleSleep(enabled: boolean, minutes: number): void {
    this.runtime.configureIdleSleep(enabled, minutes)
  }

  beginTranslationRequest(): void {
    this.runtime.beginRequest()
  }

  endTranslationRequest(): void {
    this.runtime.endRequest()
  }

  async resolveProviderConfig(
    settings: LocalTranslationSettings,
    signal?: AbortSignal
  ): Promise<TranslationProviderConfig> {
    const engineBinary = await this.resolveEngineBinary()
    const spec = LOCAL_TRANSLATION_MODEL_SPECS[settings.modelId]
    const modelPath = localTranslationModelFilePath(this.dataRoot, settings.modelId)
    const modelReady = await verifyGgufFile(modelPath, spec.minBytes)
    if (!engineBinary || !modelReady) {
      throw new Error('本机翻译模型尚未安装，请先在「设置 → 聊天」中点击一键安装。')
    }
    this.runtime.configureIdleSleep(settings.idleSleepEnabled, settings.idleSleepMinutes)
    const port = await this.runtime.ensureReady({
      binaryPath: engineBinary,
      modelPath,
      modelId: settings.modelId,
      signal
    })
    return {
      key: 'local-translation',
      baseUrl: `http://127.0.0.1:${port}/v1`,
      model: settings.modelId,
      protocol: 'openai-compatible'
    }
  }

  async shutdown(): Promise<void> {
    this.installController?.abort(new Error('应用正在关闭。'))
    await this.runtime.shutdown()
  }

  private async performInstall(
    modelId: LocalTranslationModelId,
    signal: AbortSignal
  ): Promise<void> {
    const fetcher = this.ports.fetcher ?? (await resolveDefaultFetcher())
    try {
      let engineBinary = await this.resolveEngineBinary()
      if (!engineBinary) {
        const platform = this.ports.platform ?? process.platform
        const arch = this.ports.arch ?? process.arch
        if (platform !== 'darwin' || arch !== 'arm64') {
          throw new Error('当前设备暂不支持自动安装本机翻译引擎。')
        }
        const engineDir = localTranslationEngineDirectory(this.dataRoot)
        const binParentDir = await privateToolDirectory(join(this.dataRoot, 'bin'))
        const archivePath = join(binParentDir, '.local-engine.zip')
        this.setInstallState({
          status: 'downloading',
          modelId,
          phase: 'engine',
          downloadedBytes: 0,
          totalBytes: 0,
          percent: 0,
          bytesPerSec: 0
        })
        await downloadWithMirrors({
          urls: LOCAL_TRANSLATION_ENGINE_URLS_DARWIN_ARM64,
          destination: archivePath,
          signal,
          fetcher,
          minBytes: 1_000_000,
          onProgress: (p) =>
            void this.setInstallState({ status: 'downloading', modelId, phase: 'engine', ...p })
        })
        engineBinary = await extractLocalEngineArchive(archivePath, engineDir, 'llama-server')
      }

      const spec = LOCAL_TRANSLATION_MODEL_SPECS[modelId]
      const modelPath = localTranslationModelFilePath(this.dataRoot, modelId)
      if (!(await verifyGgufFile(modelPath, spec.minBytes))) {
        this.setInstallState({
          status: 'downloading',
          modelId,
          phase: 'model',
          downloadedBytes: 0,
          totalBytes: 0,
          percent: 0,
          bytesPerSec: 0
        })
        await downloadWithMirrors({
          urls: spec.urls,
          destination: modelPath,
          signal,
          fetcher,
          minBytes: spec.minBytes,
          verifyGgufHeader: true,
          onProgress: (p) =>
            void this.setInstallState({ status: 'downloading', modelId, phase: 'model', ...p })
        })
      }

      await this.setInstallState({ status: 'verifying', modelId })
      if (!(await verifyGgufFile(modelPath, spec.minBytes))) {
        throw new Error('模型文件校验失败，请重新安装。')
      }

      await this.setInstallState({ status: 'starting', modelId })
      await this.runtime.ensureReady({
        binaryPath: engineBinary,
        modelPath,
        modelId,
        signal
      })

      await this.ports.onInstalled?.(modelId)
      await this.setInstallState({ status: 'idle' })
    } catch (error) {
      if (signal.aborted) {
        await this.setInstallState({ status: 'idle' })
        throw error
      }
      const message =
        error instanceof Error && error.message
          ? error.message
          : '安装失败，请检查网络连接或磁盘空间后重试。'
      await this.setInstallState({ status: 'error', modelId, message })
      throw error
    }
  }

  private setInstallState(next: LocalTranslationInstallState): Promise<void> {
    this.installState = next
    return this.emitStatus(next)
  }

  private async emitStatus(installStateOverride?: LocalTranslationInstallState): Promise<void> {
    if (!this.ports.onStatusChange) {
      return
    }
    const status = await this.status(installStateOverride)
    this.ports.onStatusChange(status)
  }
}
