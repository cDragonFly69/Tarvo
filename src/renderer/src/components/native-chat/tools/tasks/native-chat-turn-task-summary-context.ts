import { createContext } from 'react'

/** A turn summary owns its accepted plan; ungrouped/subagent rows still render plans inline. */
export const NativeChatTurnTaskSummaryContext = createContext(false)
