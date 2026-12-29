import { describe, expect, test } from 'vitest'
import { nativeChatTranslationError } from './native-chat-translation-state'

describe('nativeChatTranslationError', () => {
  test('strips Electron IPC wrapper and custom Error subclass names', () => {
    expect(
      nativeChatTranslationError(
        new Error(
          "Error invoking remote method 'nativeChatTranslation:outgoing': TranslationPlaceholderError: 翻译时未能完整保留原文中的代码或链接，已保留原文。请重试翻译，或关闭翻译后直接发送原文。"
        )
      )
    ).toBe(
      '翻译时未能完整保留原文中的代码或链接，已保留原文。请重试翻译，或关闭翻译后直接发送原文。'
    )

    expect(
      nativeChatTranslationError(
        new Error(
          "Error invoking remote method 'nativeChatTranslation:outgoing': Error: 翻译 API 账号没有接口权限。"
        )
      )
    ).toBe('翻译 API 账号没有接口权限。')

    expect(
      nativeChatTranslationError(
        "Error: Error invoking remote method 'nativeChatTranslation:incoming': TranslationTransportError: 翻译 API 连接失败，请检查网络后重试。"
      )
    ).toBe('翻译 API 连接失败，请检查网络后重试。')
  })

  test('strips standalone JS error class prefixes and falls back on empty messages', () => {
    expect(
      nativeChatTranslationError(
        'TranslationPlaceholderError: 翻译时未能完整保留原文中的代码或链接。'
      )
    ).toBe('翻译时未能完整保留原文中的代码或链接。')
    expect(nativeChatTranslationError(new Error('会话正在启动。连接后可发送译文。'))).toBe(
      '会话正在启动。连接后可发送译文。'
    )
    expect(
      nativeChatTranslationError(
        "Error invoking remote method 'nativeChatTranslation:outgoing': Error: "
      )
    ).toBe('翻译失败，请稍后重试。')
  })
})
