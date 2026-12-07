import { extname } from 'node:path'
import {
  MAX_STUDIO_IMAGE_BYTES,
  type StudioImageMime
} from '../../../shared/dravion-tools/image-studio-contract'
import { assertRasterImagePreviewWithinLimits } from '../../../shared/file-preview/raster-image-preview-limits'

const PNG_SIGNATURE = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])

export function studioImageMime(bytes: Buffer): StudioImageMime {
  if (bytes.length < 12 || bytes.length > MAX_STUDIO_IMAGE_BYTES) {
    throw new Error('图片为空或超过 20 MB 上限。')
  }
  let mime: StudioImageMime
  if (bytes.subarray(0, 8).equals(PNG_SIGNATURE)) {
    mime = 'image/png'
  } else if (bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255) {
    mime = 'image/jpeg'
  } else if (
    bytes.toString('ascii', 0, 4) === 'RIFF' &&
    bytes.toString('ascii', 8, 12) === 'WEBP'
  ) {
    mime = 'image/webp'
  } else {
    throw new Error('返回的产物不是可验证的 PNG、JPEG 或 WebP。')
  }
  assertRasterImagePreviewWithinLimits(bytes, mime)
  return mime
}

export function readStudioImageMime(path: string, bytes: Buffer): StudioImageMime {
  const mime = studioImageMime(bytes)
  const extensions = {
    'image/png': ['.png'],
    'image/jpeg': ['.jpg', '.jpeg'],
    'image/webp': ['.webp']
  }
  if (!extensions[mime].includes(extname(path).toLowerCase())) {
    throw new Error('图片扩展名与实际格式不一致。')
  }
  return mime
}
