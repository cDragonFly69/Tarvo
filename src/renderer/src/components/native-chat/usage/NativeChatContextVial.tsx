import type { CSSProperties } from 'react'
import './native-chat-context-vial.css'

/** The provider's real window fill, deliberately independent of subscription quota. */
export function NativeChatContextVial({ filled }: { filled: number }): React.JSX.Element {
  return (
    <span
      aria-hidden="true"
      className="native-chat-context-vial"
      data-empty={filled <= 0 || undefined}
      data-full={filled >= 100 || undefined}
      style={{ '--context-vial-fill': `${filled}%` } as CSSProperties}
    >
      <span className="native-chat-context-vial-chamber">
        <span className="native-chat-context-vial-liquid">
          <span className="native-chat-context-vial-wave" />
          <span className="native-chat-context-vial-wave native-chat-context-vial-wave-back" />
        </span>
      </span>
      <span className="native-chat-context-vial-rim" />
      <span className="native-chat-context-vial-marks" />
      <span className="native-chat-context-vial-glint" />
    </span>
  )
}
