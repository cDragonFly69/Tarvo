import type {
  ImageApiFormat,
  ImageApiProfile
} from '../../../shared/tavro-tools/image-api-contract'
import type {
  StudioAspectRatio,
  StudioImageQuality,
  StudioReferenceImageInput
} from '../../../shared/tavro-tools/image-studio-contract'

export type ImageApiConfig = Pick<ImageApiProfile, 'name' | 'model' | 'format' | 'baseUrl'> & {
  key: string
}

export type ImageGenerationOptions = {
  aspectRatio?: StudioAspectRatio
  quality?: StudioImageQuality
  referenceImages?: readonly StudioReferenceImageInput[]
}

function validateBaseUrl(baseUrl: string): URL {
  let url: URL
  try {
    url = new URL(baseUrl)
  } catch {
    throw new Error('生图 API 基础地址无效。')
  }
  if (url.username || url.password || url.search || url.hash) {
    throw new Error('API 地址不能包含凭据、查询参数或片段。')
  }
  if (
    url.protocol !== 'https:' &&
    !(url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname))
  ) {
    throw new Error('远程 API 请使用 HTTPS。本机服务可以使用 HTTP。')
  }
  if (/\/(images\/generations|responses|chat\/completions|messages)\/?$/.test(url.pathname)) {
    throw new Error('请填写 API 基础地址，不要包含具体接口路径。')
  }
  return url
}

export function imageApiEndpoint(
  baseUrl: string,
  format: ImageApiFormat = 'gpt-image',
  model?: string
): string {
  const url = validateBaseUrl(baseUrl)
  const root = url.href.replace(/\/$/, '')
  switch (format) {
    case 'gemini-generate': {
      const m = encodeURIComponent(model || 'gemini-2.5-flash-image')
      return `${root}/models/${m}:generateContent`
    }
    case 'gemini-imagen': {
      const m = encodeURIComponent(model || 'imagen-3.0-generate-002')
      return `${root}/models/${m}:predict`
    }
    case 'openai-chat-image':
      return `${root}/chat/completions`
    case 'gpt-image':
    case 'openai-compatible':
    default:
      return `${root}/images/generations`
  }
}

function mapSizeForOpenAi(
  aspectRatio: StudioAspectRatio | undefined,
  format: ImageApiFormat
): string | undefined {
  if (!aspectRatio) {
    return undefined
  }
  if (format === 'gpt-image') {
    switch (aspectRatio) {
      case '16:9':
      case '3:2':
      case '4:3':
        return '1536x1024'
      case '9:16':
        return '1024x1536'
      case '1:1':
      default:
        return '1024x1024'
    }
  }
  switch (aspectRatio) {
    case '16:9':
    case '3:2':
      return '1792x1024'
    case '9:16':
      return '1024x1792'
    case '4:3':
    case '1:1':
    default:
      return '1024x1024'
  }
}

export function buildImageApiRequest(
  config: ImageApiConfig,
  prompt: string,
  options?: ImageGenerationOptions
): { endpoint: string; headers: Record<string, string>; body: string } {
  const endpoint = imageApiEndpoint(config.baseUrl, config.format, config.model)
  const refs = options?.referenceImages ?? []
  const aspectHint = options?.aspectRatio ? `\nAspect ratio: ${options.aspectRatio}` : ''

  if (config.format === 'gemini-generate') {
    const parts: Record<string, unknown>[] = [
      ...refs.map((ref) => ({
        inlineData: { mimeType: ref.mime, data: ref.dataBase64 }
      })),
      { text: `${prompt}${aspectHint}` }
    ]
    return {
      endpoint,
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': config.key,
        Authorization: `Bearer ${config.key}`
      },
      body: JSON.stringify({
        contents: [{ role: 'user', parts }],
        generationConfig: {
          responseModalities: ['TEXT', 'IMAGE'],
          ...(options?.aspectRatio ? { imageConfig: { aspectRatio: options.aspectRatio } } : {})
        }
      })
    }
  }

  if (config.format === 'gemini-imagen') {
    return {
      endpoint,
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': config.key,
        Authorization: `Bearer ${config.key}`
      },
      body: JSON.stringify({
        instances: [{ prompt }],
        parameters: {
          sampleCount: 1,
          ...(options?.aspectRatio ? { aspectRatio: options.aspectRatio } : {})
        }
      })
    }
  }

  if (config.format === 'openai-chat-image') {
    const content: unknown =
      refs.length > 0
        ? [
            ...refs.map((ref) => ({
              type: 'image_url',
              image_url: { url: `data:${ref.mime};base64,${ref.dataBase64}` }
            })),
            { type: 'text', text: `${prompt}${aspectHint}` }
          ]
        : `${prompt}${aspectHint}`
    return {
      endpoint,
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${config.key}`
      },
      body: JSON.stringify({
        model: config.model,
        messages: [{ role: 'user', content }],
        modalities: ['image', 'text']
      })
    }
  }

  const size = mapSizeForOpenAi(options?.aspectRatio, config.format)
  const quality =
    options?.quality === 'hd'
      ? config.format === 'gpt-image'
        ? 'high'
        : 'hd'
      : options?.quality === 'standard'
        ? config.format === 'gpt-image'
          ? 'medium'
          : 'standard'
        : undefined
  return {
    endpoint,
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${config.key}`
    },
    body: JSON.stringify({
      model: config.model,
      prompt,
      n: 1,
      ...(size ? { size } : {}),
      ...(quality ? { quality } : {}),
      ...(config.format === 'openai-compatible' ? { response_format: 'b64_json' } : {})
    })
  }
}

function parseImageUrlField(urlVal: unknown): { b64?: string; url?: string } | null {
  if (typeof urlVal !== 'string') {
    return null
  }
  const dataMatch = urlVal.match(/^data:image\/(?:png|jpeg|webp);base64,([A-Za-z0-9+/=\s]+)$/)
  if (dataMatch?.[1]) {
    return { b64: dataMatch[1] }
  }
  if (/^https?:\/\//.test(urlVal)) {
    return { url: urlVal }
  }
  return null
}

export function extractChatImageFromJson(json: unknown): { b64?: string; url?: string } | null {
  if (!json || typeof json !== 'object') {
    return null
  }
  const choices = Array.isArray((json as Record<string, unknown>).choices)
    ? ((json as Record<string, unknown>).choices as Record<string, unknown>[])
    : []
  const msg = choices[0]?.message as Record<string, unknown> | undefined
  if (!msg) {
    return null
  }
  if (Array.isArray(msg.images)) {
    for (const entry of msg.images) {
      const rec = entry as Record<string, unknown>
      const urlVal =
        rec?.image_url && typeof rec.image_url === 'object'
          ? (rec.image_url as Record<string, unknown>).url
          : rec?.url
      const found = parseImageUrlField(urlVal)
      if (found) {
        return found
      }
    }
  }
  const content = msg.content
  if (typeof content === 'string') {
    const dataMatch = content.match(/data:image\/(?:png|jpeg|webp);base64,([A-Za-z0-9+/=]+)/)
    if (dataMatch?.[1]) {
      return { b64: dataMatch[1] }
    }
    const mdUrl = content.match(/!\[[^\]]*\]\((https?:\/\/[^\s)]+)\)/)
    if (mdUrl?.[1]) {
      return { url: mdUrl[1] }
    }
  } else if (Array.isArray(content)) {
    for (const part of content) {
      const p = part as Record<string, unknown>
      const urlVal =
        p.image_url && typeof p.image_url === 'object'
          ? (p.image_url as Record<string, unknown>).url
          : p.url
      const found = parseImageUrlField(urlVal)
      if (found) {
        return found
      }
    }
  }
  return null
}

export function extractGeminiImageFromJson(json: unknown): string | null {
  if (!json || typeof json !== 'object') {
    return null
  }
  const root = json as Record<string, unknown>
  if (Array.isArray(root.predictions)) {
    for (const pred of root.predictions) {
      const b64 = (pred as Record<string, unknown>)?.bytesBase64Encoded
      if (typeof b64 === 'string' && b64.length > 0) {
        return b64
      }
    }
  }
  if (Array.isArray(root.candidates)) {
    for (const cand of root.candidates) {
      const content = (cand as Record<string, unknown>)?.content as
        | Record<string, unknown>
        | undefined
      const parts = Array.isArray(content?.parts) ? content.parts : []
      for (const part of parts) {
        const p = part as Record<string, unknown>
        const inline = (p.inlineData ?? p.inline_data) as Record<string, unknown> | undefined
        if (typeof inline?.data === 'string' && inline.data.length > 0) {
          return inline.data
        }
      }
    }
  }
  return null
}
