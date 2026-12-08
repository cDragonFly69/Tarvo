import { describe, expect, it } from 'vitest'
import { officialBrandCatalogSource } from './cc-switch-brand-catalogs'

const ids = (brand: string, body: string) =>
  officialBrandCatalogSource(brand)!
    .parse(body)
    .map((model) => model.id)

describe('official brand catalog parsers', () => {
  it('reads only the generated xAI language union without executing source or including media models', () => {
    const source = [
      'export type KnownModelId = | "grok-next" | "grok-next-fast";',
      'export type ModelId = KnownModelId | (string & {});',
      'export type KnownImageModelId = "grok-image";',
      'export type KnownVideoModelId = "grok-video";',
      'throw new Error("remote source must never execute")'
    ].join('\n')
    expect(ids('xai', source)).toEqual(['grok-next', 'grok-next-fast'])
    expect(() => ids('xai', source.replace('"grok-next"', 'runRemoteCode()'))).toThrow(
      'unsupported'
    )
    expect(() => ids('xai', 'export type KnownImageModelId = "grok-image";')).toThrow('declaration')
  })

  it('resolves only Google valid-model declarations without evaluating remote code', () => {
    const source = [
      "export const LATEST = 'gemini-next-pro';",
      'export let CURRENT = LATEST;',
      "export const DEPRECATED = 'none';",
      "export const EMBEDDING = 'gemini-embedding';",
      'export const VALID_GEMINI_MODELS = new Set([CURRENT, LATEST, DEPRECATED,]);',
      'throw new Error("remote source must never execute")'
    ].join('\n')
    expect(ids('google', source)).toEqual(['gemini-next-pro'])
    expect(() => ids('google', source.replace('CURRENT = LATEST', 'CURRENT = CURRENT'))).toThrow(
      'unresolved'
    )
    expect(() => ids('google', source.replace('CURRENT = LATEST', 'CURRENT = UNKNOWN'))).toThrow(
      'unresolved'
    )
  })

  it('reads DeepSeek model header rather than version labels or retired aliases', () => {
    expect(
      ids(
        'deepseek',
        [
          '# Models & Pricing',
          '| MODEL | MODEL | deepseek-next(1) | `deepseek-next-pro` |',
          '| MODEL VERSION | | DeepSeek-Release-123 | DeepSeek-Release-456 |',
          'Retired: `deepseek-old`.'
        ].join('\n')
      )
    ).toEqual(['deepseek-next', 'deepseek-next-pro'])
    expect(() => ids('deepseek', '<html>regional denial</html>')).toThrow('table')
  })

  it('reads exact Zhipu text and vision API enum fields, rejects YAML aliases and unsafe IDs', () => {
    const source = [
      '````yaml /openapi/openapi.json post /chat/completions',
      'components:',
      '  schemas:',
      '    ChatCompletionTextRequest:',
      '      properties:',
      '        model:',
      '          enum: [glm-next, glm-next-flash]',
      '    ChatCompletionVisionRequest:',
      '      properties:',
      '        model:',
      '          enum: [glm-next-vision]',
      '    ImageGenerationRequest:',
      '      properties:',
      '        model:',
      '          enum: [glm-image]',
      '````'
    ].join('\n')
    expect(ids('zhipu', source)).toEqual(['glm-next', 'glm-next-flash', 'glm-next-vision'])
    expect(() =>
      ids('zhipu', source.replace('[glm-next-vision]', '["https://invalid.example"]'))
    ).toThrow()
    expect(() =>
      ids(
        'zhipu',
        source
          .replace('[glm-next, glm-next-flash]', '&models [glm-next]')
          .replace('[glm-next-vision]', '*models')
      )
    ).toThrow()
  })

  it('excludes retired Kimi, non-language MiniMax and older Qwen sections', () => {
    expect(
      ids(
        'kimi',
        '## 多模态模型\n| `kimi-next` | Current |\n## 已下线模型\n| `kimi-old` | Retired |'
      )
    ).toEqual(['kimi-next'])
    expect(
      ids(
        'minimax',
        [
          '## 可用模型',
          '### 语言模型',
          '| [MiniMax-Next](https://platform.minimax.cn/docs/guides/text-generation.md) | Current |',
          '### 视频模型',
          '| [MiniMax-Video](https://platform.minimax.cn/docs/guides/video-generation.md) | Video |',
          '## 历史模型',
          '| [MiniMax-Old](https://platform.minimax.cn/docs/guides/text-generation.md) | Retired |'
        ].join('\n')
      )
    ).toEqual(['MiniMax-Next'])
    expect(
      ids(
        'qwen',
        '## 推荐模型 <span id="current" />\n<code>qwen-next</code><code>other-brand</code>\n## 旧版模型\n<code>qwen-old</code>'
      )
    ).toEqual(['qwen-next'])
    expect(officialBrandCatalogSource('__proto__')).toBeUndefined()
    for (const brand of ['google', 'deepseek', 'zhipu', 'kimi', 'minimax', 'qwen']) {
      expect(() => ids(brand, '# Unavailable\nNo model data')).toThrow()
    }
  })
})
