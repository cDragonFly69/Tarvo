import { createHash } from 'node:crypto'
import type {
  TranslationResult,
  TranslationProfileInput,
  TranslationSource,
  TranslationFlags
} from '../../../shared/dravion-tools/chat-translation-contract'
import {
  needsTranslation,
  protectTranslation,
  restorePartialTranslation,
  restoreTranslation,
  translationPrompt
} from '../../../shared/dravion-tools/chat-translation-text'
import type { MainHttpClient } from '../../network/http-client'
import type { TranslationStore } from './translation-store'
import {
  resolveTranslationProvider,
  translateWithProvider,
  type TranslationProviderConfig
} from './translation-transport'

const TRANSLATION_TIMEOUT_MS = 180_000
const MAX_ACTIVE_TRANSLATIONS = 3
type Running = { direction: keyof TranslationFlags; controller: AbortController }
type TranslationRequest = {
  id: string
  text: string
  direction: keyof TranslationFlags
  progress: (text: string) => void
}

export class ChatTranslationService {
  private readonly active = new Map<string, Running>()

  constructor(
    readonly storage: TranslationStore,
    private readonly ports: {
      fetch: MainHttpClient['fetch']
      resolveCcSwitch: (
        source: Extract<TranslationSource, { kind: 'cc-switch' }>
      ) => TranslationProviderConfig
    }
  ) {}

  saveProfile(input: TranslationProfileInput): void {
    this.assertIdle()
    this.storage.saveProfile(input)
  }

  selectSource(source: TranslationSource | null): void {
    this.assertIdle()
    if (source) {
      this.provider(source)
    }
    this.storage.setSource(source)
  }

  setFlags(flags: TranslationFlags): void {
    this.storage.setFlags(flags)
    for (const task of this.active.values()) {
      if (!flags[task.direction]) {
        task.controller.abort(new Error('翻译已关闭。'))
      }
    }
  }

  cancel(id: string): void {
    this.active.get(id)?.controller.abort(new Error('翻译已取消。'))
  }

  async translate({
    id,
    text,
    direction,
    progress
  }: TranslationRequest): Promise<TranslationResult> {
    const from = direction === 'outgoing' ? 'zh-CN' : 'en'
    const to = direction === 'outgoing' ? 'en' : 'zh-CN'
    if (!this.storage.flags()[direction] || !needsTranslation(text, from, to)) {
      return { state: 'skipped' }
    }
    const source = this.storage.source()
    if (!source) {
      throw new Error('请在聊天设置中选择翻译 API。')
    }
    if (this.active.has(id) || this.active.size >= MAX_ACTIVE_TRANSLATIONS) {
      throw new Error('有翻译正在处理，请稍后重试。')
    }
    const config = this.provider(source)
    const cacheKey = createHash('sha256')
      .update(
        JSON.stringify([
          3,
          direction,
          text,
          source,
          config.model,
          config.endpoint,
          config.protocol,
          config.bearer,
          config.key
        ])
      )
      .digest('hex')
    const cached = this.storage.getCached(cacheKey)
    if (cached !== undefined) {
      return { state: 'translated', text: cached }
    }
    const controller = new AbortController()
    this.active.set(id, { direction, controller })
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(TRANSLATION_TIMEOUT_MS)])
    try {
      const protectedSpans = protectTranslation(text).values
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
      this.storage.cache(cacheKey, translated)
      return { state: 'translated', text: translated }
    } finally {
      this.active.delete(id)
    }
  }

  private assertIdle(): void {
    if (this.active.size) {
      throw new Error('翻译正在进行，结束后可更换 API。')
    }
  }

  private provider(source: TranslationSource) {
    return resolveTranslationProvider(
      source.kind === 'profile'
        ? this.storage.readProfile(source.id)
        : this.ports.resolveCcSwitch(source)
    )
  }
}
