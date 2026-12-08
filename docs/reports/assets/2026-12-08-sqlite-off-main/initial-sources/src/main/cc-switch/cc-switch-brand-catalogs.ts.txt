import { parse as parseYaml } from 'yaml'
import { z } from 'zod'
import { lazyZodSchema } from '../../shared/schema/lazy-zod-schema'
import { isCcSwitchModelId, type CcSwitchModel } from '../../shared/cc-switch/cc-switch-types'

type OfficialBrandCatalogSource = {
  url: string
  parse: (body: string) => CcSwitchModel[]
}

const MAX_MODELS = 2048
const zhipuSchema = lazyZodSchema(() => {
  const modelSchema = z.object({
    properties: z.object({
      model: z.object({ enum: z.array(z.string().refine(isCcSwitchModelId)) })
    })
  })
  return z.object({
    components: z.object({
      schemas: z.object({
        ChatCompletionTextRequest: modelSchema,
        ChatCompletionVisionRequest: modelSchema
      })
    })
  })
})

function catalog(ids: string[]): CcSwitchModel[] {
  const unique = [...new Set(ids)]
  if (!unique.length || unique.length > MAX_MODELS || unique.some((id) => !isCcSwitchModelId(id))) {
    throw new Error('The official documentation did not contain a valid model catalog.')
  }
  return unique.map((id) => ({ id, label: id, reasoningLevels: [] }))
}

function deepseekModels(body: string): CcSwitchModel[] {
  const row = body.split('\n').find((line) => /^\|\s*MODEL\s*\|/.test(line))
  if (!row) {
    throw new Error('The DeepSeek model table could not be read.')
  }
  return catalog(
    row
      .split('|')
      .map((cell) =>
        cell
          .trim()
          .replace(/\(\d+\)$/, '')
          .replace(/^`|`$/g, '')
      )
      .filter((cell) => /^deepseek-[a-z0-9.-]+$/.test(cell))
  )
}

function zhipuModels(body: string): CcSwitchModel[] {
  const yaml = body.match(/^(`{3,})ya?ml[^\n]*\n([\s\S]*?)^\1\s*$/m)?.[2]
  if (!yaml) {
    throw new Error('The Zhipu API schema could not be read.')
  }
  const document = zhipuSchema.parse(parseYaml(yaml, { maxAliasCount: 0, uniqueKeys: true }))
  return catalog([
    ...document.components.schemas.ChatCompletionTextRequest.properties.model.enum,
    ...document.components.schemas.ChatCompletionVisionRequest.properties.model.enum
  ])
}

function googleModels(body: string): CcSwitchModel[] {
  const members = body.match(
    /export const VALID_GEMINI_MODELS\s*=\s*new Set\(\[([\s\S]*?)\]\)/
  )?.[1]
  if (!members) {
    throw new Error('The Google model catalog declaration could not be read.')
  }
  const declarations = new Map<string, string>()
  for (const match of body.matchAll(
    /^export (?:const|let) ([A-Z][A-Z0-9_]*)\s*=\s*('[-a-z0-9.]+'|[A-Z][A-Z0-9_]*);/gm
  )) {
    declarations.set(match[1], match[2])
  }
  const resolve = (name: string): string => {
    const seen = new Set<string>()
    let value = name
    while (!value.startsWith("'")) {
      if (seen.has(value) || !declarations.has(value)) {
        throw new Error('The Google model catalog contains an unresolved model declaration.')
      }
      seen.add(value)
      value = declarations.get(value)!
    }
    return value.slice(1, -1)
  }
  const ids = members
    .split(',')
    .map((name) => name.trim())
    .filter(Boolean)
    .map(resolve)
  return catalog(ids.filter((id) => id !== 'none'))
}

function markdownSection(body: string, heading: string): string {
  const lines = body.split('\n')
  const start = lines.findIndex((line) => line === heading || line.startsWith(`${heading} <span `))
  if (start === -1) {
    throw new Error('The official model section could not be read.')
  }
  const depth = heading.match(/^#+/)![0].length
  const end = lines.findIndex(
    (line, index) => index > start && new RegExp(`^#{1,${depth}} `).test(line)
  )
  return lines.slice(start + 1, end === -1 ? undefined : end).join('\n')
}

function kimiModels(body: string): CcSwitchModel[] {
  const section = markdownSection(body, '## 多模态模型')
  return catalog(
    [...section.matchAll(/^\| `((?:kimi|moonshot)-[a-z0-9.-]+)` \|/gm)].map((match) => match[1])
  )
}

function minimaxModels(body: string): CcSwitchModel[] {
  const section = markdownSection(markdownSection(body, '## 可用模型'), '### 语言模型')
  return catalog(
    [
      ...section.matchAll(
        /^\| \[(MiniMax-[A-Za-z0-9.-]+)\]\(https:\/\/platform\.minimax(?:i)?\.c(?:n|om)\/docs\//gm
      )
    ].map((match) => match[1])
  )
}

function qwenModels(body: string): CcSwitchModel[] {
  const section = markdownSection(body, '## 推荐模型')
  return catalog([...section.matchAll(/<code>(qwen[a-z0-9.-]+)<\/code>/g)].map((match) => match[1]))
}

function xaiModels(body: string): CcSwitchModel[] {
  const declaration = /export\s+type\s+KnownModelId\s*=([\s\S]*?);/.exec(body)?.[1]
  if (!declaration) {
    throw new Error('The xAI language model declaration could not be read.')
  }
  const members = declaration.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\r\n]*/g, '')
  return catalog(
    members
      .split('|')
      .map((member) => member.trim())
      .filter(Boolean)
      .map((member) => {
        const id = /^['"](grok-[a-z0-9.-]+)['"]$/.exec(member)?.[1]
        if (!id) {
          throw new Error('The xAI language model declaration has an unsupported format.')
        }
        return id
      })
  )
}

const sources: Readonly<Record<string, OfficialBrandCatalogSource>> = {
  xai: {
    url: 'https://api.github.com/repos/xai-org/xai-sdk-ts/contents/src/models.ts',
    parse: xaiModels
  },
  google: {
    url: 'https://api.github.com/repos/google-gemini/gemini-cli/contents/packages/core/src/config/models.ts',
    parse: googleModels
  },
  deepseek: { url: 'https://api-docs.deepseek.com/quick_start/pricing.md', parse: deepseekModels },
  zhipu: {
    url: 'https://docs.bigmodel.cn/api-reference/%E6%A8%A1%E5%9E%8B-api/%E5%AF%B9%E8%AF%9D%E8%A1%A5%E5%85%A8.md',
    parse: zhipuModels
  },
  kimi: { url: 'https://platform.kimi.com/docs/models.md', parse: kimiModels },
  minimax: { url: 'https://platform.minimax.cn/docs/faq/models.md', parse: minimaxModels },
  qwen: {
    url: 'https://help.aliyun.com/zh/model-studio/text-generation-model.md',
    parse: qwenModels
  }
}

export function officialBrandCatalogSource(brand: string): OfficialBrandCatalogSource | undefined {
  return Object.hasOwn(sources, brand) ? sources[brand] : undefined
}
