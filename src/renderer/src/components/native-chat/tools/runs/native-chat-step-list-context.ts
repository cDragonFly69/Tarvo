import { createContext } from 'react'

/** The row's turn already sits behind its own summary bar, or was cut short: its steps draw as a
 *  plain list, not behind a second summary. */
export const NativeChatStepListContext = createContext(false)
