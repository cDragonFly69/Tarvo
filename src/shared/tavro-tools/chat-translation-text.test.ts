import { describe, expect, test } from 'vitest'
import {
  needsTranslation,
  protectTranslation,
  restorePartialTranslation,
  restoreTranslation,
  splitTranslationBlocks,
  TranslationPlaceholderError
} from './chat-translation-text'

describe('splitTranslationBlocks', () => {
  test('isolates multiline fenced code blocks from surrounding prose', () => {
    const input = [
      '请看这段 `inline()` 代码和 https://tavro.dev/docs：',
      '',
      '```ts',
      'const msg = "你好世界"',
      'console.log(msg)',
      '```',
      '',
      '然后检查 src/shared/tavro-tools/chat-translation-text.ts 文件。'
    ].join('\n')

    const segments = splitTranslationBlocks(input)
    expect(segments.map((s) => s.kind)).toEqual(['prose', 'preserved', 'prose'])
    expect(segments[1]).toEqual({
      kind: 'preserved',
      text: '```ts\nconst msg = "你好世界"\nconsole.log(msg)\n```'
    })
    expect(segments.map((s) => s.text).join('')).toBe(input)
  })

  test('skips translation when message only contains fenced code blocks', () => {
    const codeOnly = '```python\ndef hello():\n    print("你好")\n```'
    expect(needsTranslation(codeOnly, 'zh-CN', 'en')).toBe(false)
    expect(needsTranslation(codeOnly, 'en', 'zh-CN')).toBe(false)
  })
})

describe('protectTranslation and tolerant restoreTranslation', () => {
  test('protects inline code, URL, and file paths without throwing on literal placeholders', () => {
    const input =
      '原文包含 [[KEEP_0]] 字面量，请检查 `npm test`、https://example.com/a/b 和 src/main/index.ts。'
    const { masked, values, tag } = protectTranslation(input)
    expect(tag).toBe('KEEP_1')
    expect(values).toEqual(['`npm test`', 'https://example.com/a/b', 'src/main/index.ts'])
    expect(masked).toContain('[[KEEP_0]]')
    expect(masked).toContain('[[KEEP_1_0]]')

    const modelOutput =
      'Original has [[KEEP_0]] literal, check 【keep_1_0】, [KEEP_1 1] and [[ KEEP_1_2 ]].'
    expect(restoreTranslation(modelOutput, values, tag)).toBe(
      'Original has [[KEEP_0]] literal, check `npm test`, https://example.com/a/b and src/main/index.ts.'
    )
  })

  test('tolerates fullwidth brackets, spaces, case changes, and legacy ⟦DV_KEEP_N⟧', () => {
    const { values, tag } = protectTranslation('Check `a` and `b` and https://a.test/x now')
    expect(tag).toBe('KEEP')
    const modelOutput = '检查 【KEEP_0】 和 [[ keep 1 ]] 以及 ⟦DV_KEEP_2⟧。'
    expect(restoreTranslation(modelOutput, values, tag)).toBe(
      '检查 `a` 和 `b` 以及 https://a.test/x now。'.replace(' now', '')
    )
  })

  test('rejects missing, duplicated, or unexpected placeholders', () => {
    const { values, tag } = protectTranslation('Check `a` and `b`.')
    expect(() => restoreTranslation('Check [[KEEP_0]].', values, tag)).toThrow(
      TranslationPlaceholderError
    )
    expect(() =>
      restoreTranslation('Check [[KEEP_0]] and [[KEEP_0]] and [[KEEP_1]].', values, tag)
    ).toThrow(TranslationPlaceholderError)
    expect(() =>
      restoreTranslation('Check [[KEEP_0]], [[KEEP_1]], [[KEEP_2]].', values, tag)
    ).toThrow(TranslationPlaceholderError)
  })

  test('restorePartialTranslation hides incomplete trailing placeholders', () => {
    const { values, tag } = protectTranslation('Check `git status`.')
    expect(restorePartialTranslation('检查 [[KE', values, tag)).toBe('检查 ')
    expect(restorePartialTranslation('检查 【KEEP_0】 完成', values, tag)).toBe(
      '检查 `git status` 完成'
    )
  })
})
