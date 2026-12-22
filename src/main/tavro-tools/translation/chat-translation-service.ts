import { createHash } from 'node:crypto'
import type {
  LocalTranslationRuntimeStatus,
  LocalTranslationSettings,
  LocalTranslationSettingsPatch,
  TranslationFlags,
  TranslationMode,
  TranslationProfileInput,
  TranslationResult,
  TranslationSource,
  TranslationState
} from '../../../shared/tavro-tools/chat-translation-contract'
import {
  needsTranslation,
  protectTranslation,
  restorePartialTranslation,
  restoreTranslation,
  translationPrompt
} from '../../../shared/tavro-tools/chat-translation-text'
import type { MainHttpClient } from '../../network/http-client'
import type { TranslationStore } from './translation-store'
import { runKeyedSerializedOperation } from '../../../shared/concurrency/keyed-serialized-operations'
import {
  resolveTranslationProvider,
  translateWithProvider,
  type TranslationProviderConfig
} from './translation-transport'

const TRANSLATION_TIMEOUT_MS = 180_000
const MAX_ACTIVE_TRANSLATIONS = 3
type Running = {
  automaticDirection?: keyof TranslationFlags
  controller: AbortController
  admitted: boolean
  done: Promise<void>
}
type TranslationRequest = {
  id: string
  text: string
  progress: (text: string) => void
} & ({ direction: 'incoming'; manual?: true } | { direction: 'outgoing'; manual?: never })

export class ChatTranslationService {
  private readonly active = new Map<string, Running>()
  private readonly configuration = new Map<string, Promise<void>>()
  private stopping = false

  constructor(
    readonly storage: TranslationStore,
    private readonly ports: {
      fetch: MainHttpClient['fetch']
      resolveCcSwitch: (
        source: Extract<TranslationSource, { kind: 'cc-switch' }>
      ) => TranslationProviderConfig | Promise<TranslationProviderConfig>
      resolveLocal?: (
        settings: LocalTranslationSettings,
        signal: AbortSignal
      ) => TranslationProviderConfig | Promise<TranslationProviderConfig>
      localStatus?: () => Promise<LocalTranslationRuntimeStatus>
      beginLocalRequest?: () => void
      endLocalRequest?: () => void
      onLocalSettingsChanged?: (settings: LocalTranslationSettings) => void
      shutdownLocal?: () => Promise<void>
    }
  ) {}

  async state(): Promise<TranslationState> {
    const localStatus = await this.ports.localStatus?.()
    return this.storage.state(localStatus)
  }

  setMode(mode: TranslationMode): Promise<void> {
    return runKeyedSerializedOperation(this.configuration, 'settings', async () => {
      this.assertIdle()
      await this.storage.setMode(mode)
    })
  }

  setLocalSettings(patch: LocalTranslationSettingsPatch): Promise<void> {
    return runKeyedSerializedOperation(this.configuration, 'settings', async () => {
      this.assertIdle()
      const next = await this.storage.setLocalSettings(patch)
      this.ports.onLocalSettingsChanged?.(next)
    })
  }

  saveProfile(input: TranslationProfileInput): Promise<void> {
    return runKeyedSerializedOperation(this.configuration, 'settings', async () => {
      this.assertIdle()
      await this.storage.saveProfile(input)
    })
  }

  selectSource(source: TranslationSource | null): Promise<void> {
    return runKeyedSerializedOperation(this.configuration, 'settings', async () => {
      this.assertIdle()
      if (source) {
        await this.provider(source)
      }
      await this.storage.setSource(source)
    })
  }

  async setFlags(flags: TranslationFlags): Promise<void> {
    await runKeyedSerializedOperation(this.configuration, 'settings', async () => {
      this.assertRunning()
      for (const task of this.active.values()) {
        if (task.admitted && task.automaticDirection && !flags[task.automaticDirection]) {
          task.controller.abort(new Error('翻译已关闭。'))
        }
      }
      await this.storage.setFlags(flags)
    })
  }

  setFlag(direction: keyof TranslationFlags, enabled: boolean): Promise<void> {
    return runKeyedSerializedOperation(this.configuration, 'settings', async () => {
      this.assertRunning()
      for (const task of this.active.values()) {
        if (task.admitted && task.automaticDirection === direction && !enabled) {
          task.controller.abort(new Error('翻译已关闭。'))
        }
      }
      await this.storage.setFlags({ ...(await this.storage.flags()), [direction]: enabled })
    })
  }

  async shutdown(): Promise<void> {
    this.stopping = true
    for (const task of this.active.values()) {
      task.controller.abort(new Error('翻译服务正在关闭。'))
    }
    await Promise.all([
      ...this.configuration.values(),
      ...[...this.active.values()].map((task) => task.done)
    ])
    await this.ports.shutdownLocal?.()
  }

  cancel(id: string): void {
    this.active.get(id)?.controller.abort(new Error('翻译已取消。'))
  }

  async translate(request: TranslationRequest): Promise<TranslationResult> {
    this.assertRunning()
    const { id, direction } = request
    if (this.active.has(id) || this.active.size >= MAX_ACTIVE_TRANSLATIONS) {
      throw new Error('有翻译正在处理，请稍后重试。')
    }
    const done = Promise.withResolvers<void>()
    const task: Running = {
      automaticDirection: request.manual ? undefined : direction,
      controller: new AbortController(),
      admitted: false,
      done: done.promise
    }
    this.active.set(id, task)
    try {
      return await this.translateRequest(request, task)
    } finally {
      this.active.delete(id)
      done.resolve()
    }
  }

  private async translateRequest(
    { text, direction, progress }: TranslationRequest,
    task: Running
  ): Promise<TranslationResult> {
    const from = direction === 'outgoing' ? 'zh-CN' : 'en'
    const to = direction === 'outgoing' ? 'en' : 'zh-CN'
    if (!needsTranslation(text, from, to)) {
      return { state: 'skipped' }
    }
    const { controller } = task
    const admitted = await runKeyedSerializedOperation(this.configuration, 'settings', async () => {
      this.assertRunning()
      controller.signal.throwIfAborted()
      const state = await this.storage.state()
      controller.signal.throwIfAborted()
      if (task.automaticDirection && !state[task.automaticDirection]) {
        return null
      }
      if (state.mode === 'local') {
        if (!this.ports.resolveLocal) {
          throw new Error('本机翻译服务当前不可用。')
        }
        const config = resolveTranslationProvider(
          await this.ports.resolveLocal(state.local, controller.signal)
        )
        controller.signal.throwIfAborted()
        task.admitted = true
        return {
          mode: 'local' as const,
          cacheScope: { kind: 'local' as const, modelId: state.local.modelId },
          config
        }
      }
      if (!state.source) {
        throw new Error('请在聊天设置中选择翻译 API。')
      }
      const config = await this.provider(state.source)
      controller.signal.throwIfAborted()
      task.admitted = true
      return {
        mode: 'api' as const,
        cacheScope: state.source,
        config
      }
    })
    if (!admitted) {
      return { state: 'skipped' }
    }
    const { mode, cacheScope, config } = admitted
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(TRANSLATION_TIMEOUT_MS)])
    const cacheKey = createHash('sha256')
      .update(
        JSON.stringify(
          mode === 'local'
            ? [3, direction, text, cacheScope]
            : [
                3,
                direction,
                text,
                cacheScope,
                config.model,
                config.endpoint,
                config.protocol,
                config.bearer,
                config.key,
                config.customHeaders ?? null
              ]
        )
      )
      .digest('hex')
    const cached = await this.storage.getCached(cacheKey)
    signal.throwIfAborted()
    if (cached !== undefined) {
      return { state: 'translated', text: cached }
    }
    const protectedSpans = protectTranslation(text).values
    if (mode === 'local') {
      this.ports.beginLocalRequest?.()
    }
    try {
      const result = await translateWithProvider(
        this.ports.fetch,
        config,
        translationPrompt(text, from, to),
        signal,
        (partial) => {
          progress(restorePartialTranslation(partial, protectedSpans))
        }
      )
      signal.throwIfAborted()
      const translated = restoreTranslation(result, protectedSpans)
      await this.storage.cache(cacheKey, translated)
      signal.throwIfAborted()
      return { state: 'translated', text: translated }
    } finally {
      if (mode === 'local') {
        this.ports.endLocalRequest?.()
      }
    }
  }

  private assertRunning(): void {
    if (this.stopping) {
      throw new Error('翻译服务正在关闭。')
    }
  }

  private assertIdle(): void {
    this.assertRunning()
    if ([...this.active.values()].some((task) => task.admitted)) {
      throw new Error('翻译正在进行，结束后可更换 API。')
    }
  }

  private async provider(source: TranslationSource) {
    return resolveTranslationProvider(
      source.kind === 'profile'
        ? await this.storage.readProfile(source.id)
        : await this.ports.resolveCcSwitch(source)
    )
  }
}
