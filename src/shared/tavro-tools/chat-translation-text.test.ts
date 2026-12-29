import { describe, expect, test } from 'vitest'
import {
  needsTranslation,
  protectTranslation,
  restorePartialTranslation,
  restoreTranslation,
  splitTranslationBlocks,
  translationBlockPrompt,
  TranslationPlaceholderError,
  translationPrompt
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

  test('isolates standalone and boundary [Image #N] / attachment markers from prose', () => {
    const leading = '[Image #1] 这个图片你无法访问查看么？'
    const leadingSegments = splitTranslationBlocks(leading)
    expect(leadingSegments).toEqual([
      { kind: 'preserved', text: '[Image #1]' },
      {
        kind: 'prose',
        text: ' 这个图片你无法访问查看么？',
        leadingWhitespace: ' ',
        core: '这个图片你无法访问查看么？',
        trailingWhitespace: ''
      }
    ])
    expect(leadingSegments.map((s) => s.text).join('')).toBe(leading)

    const multipleLeading = '[Image #1] [Image #2] 看看这两张图'
    const multipleSegments = splitTranslationBlocks(multipleLeading)
    expect(multipleSegments.map((s) => s.kind)).toEqual(['preserved', 'prose'])
    expect(multipleSegments[0]?.text).toBe('[Image #1] [Image #2]')
    expect(multipleSegments.map((s) => s.text).join('')).toBe(multipleLeading)

    const trailing = '看看这张图 [Image #1]'
    const trailingSegments = splitTranslationBlocks(trailing)
    expect(trailingSegments.map((s) => s.kind)).toEqual(['prose', 'preserved'])
    expect(trailingSegments[1]?.text).toBe('[Image #1]')
    expect(trailingSegments.map((s) => s.text).join('')).toBe(trailing)

    const standalone = '[Image #1] [File #2]'
    expect(splitTranslationBlocks(standalone)).toEqual([{ kind: 'preserved', text: standalone }])
    expect(needsTranslation(standalone, 'zh-CN', 'en')).toBe(false)

    const leadingXml = '<attached-image id="img-1" /> 看看这张图'
    const leadingXmlSegments = splitTranslationBlocks(leadingXml)
    expect(leadingXmlSegments.map((s) => s.kind)).toEqual(['preserved', 'prose'])
    expect(leadingXmlSegments[0]?.text).toBe('<attached-image id="img-1" />')
    expect(leadingXmlSegments.map((s) => s.text).join('')).toBe(leadingXml)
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

  test('keeps a leading Markdown link labelled like an attachment protected as a whole', () => {
    const input = '[Image #1](docs/a.png) 看这里'
    expect(splitTranslationBlocks(input).map((segment) => segment.kind)).toEqual(['prose'])
    expect(protectTranslation(input).values).toEqual(['[Image #1](docs/a.png)'])
  })

  test('protects mid-sentence [Image #N] / [File #N] markers case-insensitively', () => {
    const input = '请对比 [Image #1] 和 [File #2] 的内容。'
    const { masked, values, tag } = protectTranslation(input)
    expect(values).toEqual(['[Image #1]', '[File #2]'])
    expect(masked).toBe('请对比 [[KEEP_0]] 和 [[KEEP_1]] 的内容。')
    expect(restoreTranslation('Please compare [[KEEP_0]] and [[KEEP_1]].', values, tag)).toBe(
      'Please compare [Image #1] and [File #2].'
    )
  })

  test('never throws TranslationPlaceholderError and omits placeholder prompt instructions for plain text', () => {
    const plain = '现在你看看环境咋样'
    const { masked, values, tag } = protectTranslation(plain)
    expect(values).toEqual([])
    expect(masked).toBe(plain)

    const prompt = translationPrompt(plain, 'zh-CN', 'en')
    expect(prompt).not.toContain('KEEP')
    expect(translationBlockPrompt(masked, 'zh-CN', 'en', tag, undefined, false)).not.toContain(
      'KEEP'
    )
    expect(
      translationBlockPrompt('Check [[KEEP_0]]', 'en', 'zh-CN', tag, undefined, true)
    ).toContain('[[KEEP_N]]')

    // Even if a local model outputs brackets or keep-like text, plain prose with 0 protected tokens must not throw.
    expect(restoreTranslation('Check how the environment looks [keep 1]', values, tag)).toBe(
      'Check how the environment looks [keep 1]'
    )
    expect(restoreTranslation('Now check the environment [[KEEP_0]]', values, tag)).toBe(
      'Now check the environment [[KEEP_0]]'
    )
    expect(restorePartialTranslation('Now check [', values, tag)).toBe('Now check [')
  })
})
