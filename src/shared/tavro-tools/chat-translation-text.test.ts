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

  test('does not treat inline triple backticks followed by prose as an unclosed fence', () => {
    const input = '```const x = 1``` 请翻译这句\n下一行也要翻译'
    const segments = splitTranslationBlocks(input)
    expect(segments.every((s) => s.kind === 'prose')).toBe(true)
    expect(segments.map((s) => s.text).join('')).toBe(input)
  })

  test('handles CRLF line endings for fenced code blocks and pasted-text blocks', () => {
    const input = [
      'Before',
      '```ts',
      'const a = 1',
      '```',
      'Middle',
      '<pasted-text id="1">',
      'raw content',
      '</pasted-text>',
      'After'
    ].join('\r\n')

    const segments = splitTranslationBlocks(input)
    expect(segments.map((s) => s.kind)).toEqual([
      'prose',
      'preserved',
      'prose',
      'preserved',
      'prose'
    ])
    expect(segments[1]?.text).toBe('```ts\r\nconst a = 1\r\n```')
    expect(segments[3]?.text).toBe('<pasted-text id="1">\r\nraw content\r\n</pasted-text>')
    expect(segments.map((s) => s.text).join('')).toBe(input)
  })

  test('handles unclosed, nested backtick, tilde fences, and standalone attachment lines', () => {
    const nested = 'Intro\n\n````md\n```ts\nconst n = 1\n```\n````\n\nOutro'
    const nestedSegments = splitTranslationBlocks(nested)
    expect(nestedSegments.map((s) => s.kind)).toEqual(['prose', 'preserved', 'prose'])
    expect(nestedSegments[1]?.text).toBe('````md\n```ts\nconst n = 1\n```\n````')

    const tilde = 'Header\n~~~\necho 1\n~~~\nFooter'
    const tildeSegments = splitTranslationBlocks(tilde)
    expect(tildeSegments.map((s) => s.kind)).toEqual(['prose', 'preserved', 'prose'])

    const unclosed = 'Header\n```js\nconst a = 1'
    const unclosedSegments = splitTranslationBlocks(unclosed)
    expect(unclosedSegments.map((s) => s.kind)).toEqual(['prose', 'preserved'])

    const attached = 'Look at this:\n<attached-image id="img-1" />\nDone.'
    const attachedSegments = splitTranslationBlocks(attached)
    expect(attachedSegments.map((s) => s.kind)).toEqual(['prose', 'preserved', 'prose'])
    expect(attachedSegments[1]?.text).toBe('<attached-image id="img-1" />')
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
      '检查 `a` 和 `b` 以及 https://a.test/x。'
    )
  })

  test('does not false-positive on ordinary words like [Keep changes] or 【Keep】', () => {
    const { values, tag } = protectTranslation('Click `save` to continue.')
    expect(
      restoreTranslation('点击 [[KEEP_0]]，[Keep changes] 与 【Keep】 继续。', values, tag)
    ).toBe('点击 `save`，[Keep changes] 与 【Keep】 继续。')
  })

  test('does not confuse [[KEEP_1]] with [[KEEP_10]] and safely restores $& / $1 patterns', () => {
    const parts = Array.from({ length: 11 }, (_, i) => (i === 1 ? '`echo $& $1 $$`' : `\`v${i}\``))
    const input = `Items: ${parts.join(', ')}.`
    const { masked, values, tag } = protectTranslation(input)
    expect(values).toHaveLength(11)
    expect(restoreTranslation(masked.replace('Items:', '项目:'), values, tag)).toBe(
      `项目: ${parts.join(', ')}.`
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

  test('restorePartialTranslation hides incomplete trailing placeholders including trailing spaces', () => {
    const { values, tag } = protectTranslation('Check `git status`.')
    expect(restorePartialTranslation('检查 [[KE', values, tag)).toBe('检查 ')
    expect(restorePartialTranslation('检查 [[ KEEP_0 ', values, tag)).toBe('检查 ')
    expect(restorePartialTranslation('检查 【KEEP_0】 完成', values, tag)).toBe(
      '检查 `git status` 完成'
    )
  })
})
