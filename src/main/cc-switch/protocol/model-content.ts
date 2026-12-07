// Adapted from CLIProxyAPI translators at ce07d189 (MIT; see CLIProxyAPI-LICENSE).
import {
  ModelProtocolError,
  protocolArray,
  protocolObject,
  protocolText,
  type ModelContent,
  type ModelProtocol
} from './model-protocol-types'

const IMAGE_DATA = /^data:image\/(png|jpeg|gif|webp);base64,([A-Za-z0-9+/]+={0,2})$/

function imageUrl(value: unknown, detail?: unknown): ModelContent {
  const url = protocolText(value)
  if (!/^https?:\/\/[^\s]+$/i.test(url) && !IMAGE_DATA.test(url)) {
    throw new ModelProtocolError(
      'Only HTTP(S) or base64 PNG, JPEG, GIF and WebP images can be translated.'
    )
  }
  if (detail !== undefined && !['auto', 'low', 'high', 'original'].includes(String(detail))) {
    throw new ModelProtocolError('Unsupported image detail level.')
  }
  return {
    type: 'image_url',
    image_url: { url, ...(detail === undefined ? {} : { detail: String(detail) }) }
  }
}

export function readModelContent(value: unknown, protocol: ModelProtocol): ModelContent[] {
  if (typeof value === 'string') {
    return [{ type: 'text', text: value }]
  }
  if (value === undefined || value === null) {
    return []
  }
  return protocolArray(value).map((part) => {
    const row = protocolObject(part)
    if (['text', 'input_text', 'output_text'].includes(String(row.type))) {
      if (Array.isArray(row.annotations) && row.annotations.length) {
        throw new ModelProtocolError('Annotated content cannot be translated to the selected API.')
      }
      return { type: 'text', text: protocolText(row.text) }
    }
    if (row.type === 'image_url' || row.type === 'input_image') {
      const image =
        typeof row.image_url === 'string' ? { url: row.image_url } : protocolObject(row.image_url)
      return imageUrl(image.url, row.detail ?? image.detail)
    }
    if (protocol === 'anthropic' && row.type === 'image') {
      const source = protocolObject(row.source)
      if (source.type === 'url') {
        return imageUrl(source.url)
      }
      if (source.type === 'base64') {
        return imageUrl(
          `data:${protocolText(source.media_type)};base64,${protocolText(source.data)}`
        )
      }
    }
    throw new ModelProtocolError(
      `Cannot translate content type ${String(row.type)} to the selected API.`
    )
  })
}

export function anthropicContent(content: readonly ModelContent[]): Record<string, unknown>[] {
  return content.map((part) => {
    if (part.type === 'text') {
      return part
    }
    const data = IMAGE_DATA.exec(part.image_url.url)
    return {
      type: 'image',
      source: data
        ? { type: 'base64', media_type: `image/${data[1]}`, data: data[2] }
        : { type: 'url', url: part.image_url.url }
    }
  })
}
