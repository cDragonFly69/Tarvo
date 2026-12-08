import { encodeBase64Bytes } from '@/lib/base64-bytes'
import type { StudioReferenceImageInput } from '../../../../shared/tavro-tools/image-studio-contract'

export async function readFileAsReference(file: File): Promise<StudioReferenceImageInput> {
  const mime = file.type === 'image/jpeg' || file.type === 'image/webp' ? file.type : 'image/png'
  const buffer = await file.arrayBuffer()
  const bytes = new Uint8Array(buffer)
  return {
    name: file.name || 'reference.png',
    mime,
    dataBase64: encodeBase64Bytes(bytes)
  }
}
