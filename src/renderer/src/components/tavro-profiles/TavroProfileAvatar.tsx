import { GitHubUserAvatar } from '@/components/github/github-user-avatar'
import { normalizeProfileAvatarUrl } from '../../../../shared/tavro-profiles/profile-avatar-url'

/** Only the signed-in profile supplies its image; display names are never GitHub logins. */
export function TavroProfileAvatar({
  name,
  avatarUrl,
  className
}: {
  name: string
  avatarUrl?: string | null
  className: string
}): React.JSX.Element {
  const initial = (Array.from(name.trim())[0] ?? '?').toLocaleUpperCase()
  const src = normalizeProfileAvatarUrl(avatarUrl)
  return (
    <GitHubUserAvatar key={src} login="" name={initial} avatarUrl={src} className={className} />
  )
}
