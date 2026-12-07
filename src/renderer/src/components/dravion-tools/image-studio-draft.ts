import { create } from 'zustand'
import type { ImageApiProfileRef } from '../../../../shared/dravion-tools/image-api-contract'

export type ImageStudioSource =
  | { kind: 'accounts'; accountIds: string[] }
  | { kind: 'api'; profile: ImageApiProfileRef }

type ImageStudioDraft = {
  source: ImageStudioSource | null
  prompt: string
  count: number
  rotation: boolean
  model: string | null
}

export const useImageStudioDraft = create<ImageStudioDraft>(() => ({
  source: null,
  prompt: '',
  count: 1,
  rotation: false,
  model: null
}))
