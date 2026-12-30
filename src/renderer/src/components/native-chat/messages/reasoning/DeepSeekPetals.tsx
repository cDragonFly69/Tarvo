// Adapted from Tianshu-harness src/tui/activity-status.ts (Apache-2.0).
export function DeepSeekPetals(): React.JSX.Element {
  return (
    <svg
      aria-hidden
      data-deepseek-activity=""
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.65"
      strokeLinejoin="round"
      className="size-4.5 shrink-0 text-chat-thinking-deepseek motion-safe:animate-[spin_2.5s_linear_infinite]"
    >
      {[0, 120, 240].map((angle) => (
        <path
          key={angle}
          transform={`rotate(${angle} 12 12)`}
          d="M12 12C9 11 4 11 3 3C9 4 12 6 12 12Z"
        />
      ))}
    </svg>
  )
}
