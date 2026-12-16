import type { TavroProfileCloudSummary } from '../../../shared/tavro-profiles/tavro-profiles'
import { normalizeProfileAvatarUrl } from '../../../shared/tavro-profiles/profile-avatar-url'

export type TavroAccountIdentity = {
  name: string
  email: string | undefined
  initial: string
  avatarUrl?: string
}

/** How the signed-in account reads: its name (else email, else `fallbackName`) and that name's initial. */
export function resolveTavroAccountIdentity(
  cloud: TavroProfileCloudSummary | undefined,
  fallbackName: string
): TavroAccountIdentity {
  const email = cloud?.email.trim() || undefined
  const name = cloud?.displayName?.trim() || email || fallbackName
  // Array.from so an initial outside the BMP (an emoji, CJK extension) stays one whole character.
  const initial = (Array.from(name)[0] ?? '?').toLocaleUpperCase()
  const avatarUrl = normalizeProfileAvatarUrl(cloud?.avatarUrl)
  return { name, email, initial, ...(avatarUrl ? { avatarUrl } : {}) }
}
