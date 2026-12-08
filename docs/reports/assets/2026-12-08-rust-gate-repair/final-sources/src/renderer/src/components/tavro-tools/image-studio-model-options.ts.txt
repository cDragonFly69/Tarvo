import type { ImageApiProfile } from '../../../../shared/tavro-tools/image-api-contract'
import type { ImageStudioSource } from './image-studio-draft'

const DEFAULT_IMAGE_MODELS = [
  'gpt-image-1',
  'dall-e-3',
  'gemini-2.5-flash-image',
  'imagen-3.0-generate-002',
  'flux-1.1-pro'
]

export function imageStudioModelOptions(
  source: ImageStudioSource | null,
  selectedProfile: ImageApiProfile | undefined
): string[] {
  if (source?.kind === 'cc-switch' && source.provider.models?.length) {
    return [...new Set([...source.provider.models, ...DEFAULT_IMAGE_MODELS])]
  }
  if (source?.kind === 'api' && selectedProfile?.model) {
    return [...new Set([selectedProfile.model, ...DEFAULT_IMAGE_MODELS])]
  }
  return DEFAULT_IMAGE_MODELS
}
