import { useEffect, useRef, useState } from 'react'
import { useNow } from '@/lib/window-activity/use-now'

/** Shorter gaps are ordinary: most steps leave one. */
export const NATIVE_CHAT_SILENCE_SECONDS = 30

/** Seconds since `content` last changed once that is long enough to explain, else 0. `since` is a
 *  known earlier moment of silence, for a chat opened in the middle of one. */
export function useNativeChatSilentSeconds(
  content: unknown,
  since: number | null,
  watching: boolean
): number {
  const now = useNow(1_000, watching)
  const [openedAt] = useState(() => Date.now())
  const changedAt = useRef(since === null ? openedAt : Math.min(openedAt, since))
  const seen = useRef(content)
  const [seconds, setSeconds] = useState(0)
  useEffect(() => {
    if (seen.current !== content) {
      seen.current = content
      changedAt.current = Date.now()
    }
    const silent = watching ? Math.floor((now - changedAt.current) / 1000) : 0
    setSeconds(silent >= NATIVE_CHAT_SILENCE_SECONDS ? silent : 0)
  }, [content, now, watching])
  return seconds
}
