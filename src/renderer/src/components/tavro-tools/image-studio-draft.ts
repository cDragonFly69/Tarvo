import { create } from 'zustand'
import type {
  ImageApiFormat,
  ImageApiProfileRef,
  ImageApiProviderOption
} from '../../../../shared/tavro-tools/image-api-contract'
import type {
  StudioAspectRatio,
  StudioImageQuality,
  StudioReferenceImageInput
} from '../../../../shared/tavro-tools/image-studio-contract'

export type ImageStudioSource =
  | { kind: 'accounts'; accountIds: string[] }
  | { kind: 'api'; profile: ImageApiProfileRef }
  | { kind: 'cc-switch'; provider: ImageApiProviderOption; format?: ImageApiFormat }

type ImageStudioDraft = {
  source: ImageStudioSource | null
  prompt: string
  count: number
  rotation: boolean
  model: string | null
  aspectRatio: StudioAspectRatio
  quality: StudioImageQuality
  referenceImages: StudioReferenceImageInput[]
}

export const useImageStudioDraft = create<ImageStudioDraft>(() => ({
  source: null,
  prompt: '',
  count: 1,
  rotation: true,
  model: null,
  aspectRatio: '1:1',
  quality: 'standard',
  referenceImages: []
}))
