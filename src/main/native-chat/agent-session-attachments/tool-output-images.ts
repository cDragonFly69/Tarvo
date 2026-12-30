// Tool-returned pixels live once in the attachment store; the journal and wire carry only their paths.

import {
  AGENT_SESSION_MESSAGE_IMAGE_MAX_COUNT,
  AGENT_SESSION_MESSAGE_IMAGE_MAX_TOTAL_BYTES,
  base64DecodedByteLength
} from '../../../shared/agent-session/agent-session-attachments'
import { assertRasterImagePreviewWithinLimits } from '../../../shared/file-preview/raster-image-preview-limits'
import { LOCAL_PREVIEWABLE_BINARY_MAX_BYTES } from '../../runtime/files/file-preview-budget'
import { getAgentSessionAttachmentStore } from './agent-session-attachment-store-registry'

export type ToolOutputImage = { mimeType: string; data: string }

// Raster only: SVG is script-capable markup, not a picture tile.
const RASTER_EXTENSIONS = new Map([
  ['image/png', '.png'],
  ['image/jpeg', '.jpg'],
  ['image/gif', '.gif'],
  ['image/webp', '.webp'],
  ['image/bmp', '.bmp']
])

function storeToolImage({ mimeType, data }: ToolOutputImage): string | null {
  const type = mimeType.split(';')[0]!.trim().toLowerCase()
  const extension = RASTER_EXTENSIONS.get(type)
  const store = getAgentSessionAttachmentStore()
  if (!extension || !store || base64DecodedByteLength(data) > LOCAL_PREVIEWABLE_BINARY_MAX_BYTES) {
    return null
  }
  const bytes = Buffer.from(data, 'base64')
  if (bytes.length === 0 || bytes.length > LOCAL_PREVIEWABLE_BINARY_MAX_BYTES) {
    return null
  }
  try {
    // Agent bytes are untrusted: refuse non-images and decode bombs before any client draws them.
    assertRasterImagePreviewWithinLimits(bytes, type)
    return store.storeContent(bytes, extension)
  } catch {
    return null
  }
}

/** Store paths of the images one tool result holds; the store dedupes re-sent bytes. */
export function storeToolOutputImages(images: readonly ToolOutputImage[]): string[] {
  const paths: string[] = []
  let count = 0
  let total = 0
  for (const image of images) {
    total += base64DecodedByteLength(image.data)
    if (
      ++count > AGENT_SESSION_MESSAGE_IMAGE_MAX_COUNT ||
      total > AGENT_SESSION_MESSAGE_IMAGE_MAX_TOTAL_BYTES
    ) {
      break
    }
    const path = storeToolImage(image)
    if (path) {
      paths.push(path)
    }
  }
  return paths
}
