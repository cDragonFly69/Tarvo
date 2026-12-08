import { isDeepStrictEqual } from 'node:util'
import type {
  ImageStudioJob,
  ImageStudioStartInput
} from '../../../shared/tavro-tools/image-studio-contract'

export function assertSameStudioSubmission(
  previous: ImageStudioJob,
  input: Omit<ImageStudioStartInput, 'referenceImages'> & { referenceImageCount?: number }
): void {
  const {
    id,
    accountIds,
    prompt,
    count,
    rotateOnQuota,
    apiProfile,
    ccSwitchSource,
    model,
    aspectRatio,
    quality,
    referenceImageCount
  } = previous
  const priorInput = {
    id,
    accountIds,
    prompt,
    count,
    rotateOnQuota,
    ...(apiProfile ? { apiProfile } : {}),
    ...(ccSwitchSource ? { ccSwitchSource } : {}),
    ...(model ? { model } : {}),
    ...(aspectRatio ? { aspectRatio } : {}),
    ...(quality ? { quality } : {}),
    ...(referenceImageCount ? { referenceImageCount } : {})
  }
  if (!isDeepStrictEqual(priorInput, input)) {
    throw new Error('此提交已用于其他生图要求。')
  }
}
