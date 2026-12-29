import {
  formatTranslationRetryCorrection,
  needsTranslation,
  protectTranslation,
  restorePartialTranslation,
  restoreTranslation,
  splitTranslationBlocks,
  translationBlockPrompt,
  TranslationPlaceholderError,
  type TranslationLanguage
} from '../../../shared/tavro-tools/chat-translation-text'
import type { MainHttpClient } from '../../network/http-client'
import { translateWithProvider, type TranslationProviderConfig } from './translation-transport'

export async function translateSegmentedText(input: {
  text: string
  from: TranslationLanguage
  to: TranslationLanguage
  fetch: MainHttpClient['fetch']
  config: TranslationProviderConfig & { endpoint: string }
  signal: AbortSignal
  progress: (text: string) => void
}): Promise<string> {
  const { text, from, to, fetch, config, signal, progress } = input
  const segments = splitTranslationBlocks(text)
  const translatedSegments: string[] = []
  const emitProgress = (currentPartial = '') =>
    progress(
      [
        ...translatedSegments,
        currentPartial,
        ...segments.slice(translatedSegments.length + 1).map((segment) => segment.text)
      ].join('')
    )

  for (const segment of segments) {
    signal.throwIfAborted()
    if (segment.kind === 'preserved' || !needsTranslation(segment.core, from, to)) {
      translatedSegments.push(segment.text)
      continue
    }
    const { masked, values, tag } = protectTranslation(segment.core)
    const translateAttempt = async (correction?: string) => {
      const result = await translateWithProvider(
        fetch,
        config,
        translationBlockPrompt(masked, from, to, tag, correction, values.length > 0),
        signal,
        (partial) =>
          emitProgress(
            segment.leadingWhitespace +
              restorePartialTranslation(partial, values, tag) +
              segment.trailingWhitespace
          )
      )
      signal.throwIfAborted()
      return restoreTranslation(result, values, tag)
    }

    let restoredCore: string
    try {
      restoredCore = await translateAttempt()
    } catch (error) {
      if (!(error instanceof TranslationPlaceholderError)) {
        throw error
      }
      restoredCore = await translateAttempt(formatTranslationRetryCorrection(error, tag))
    }
    translatedSegments.push(segment.leadingWhitespace + restoredCore + segment.trailingWhitespace)
  }
  return translatedSegments.join('')
}
