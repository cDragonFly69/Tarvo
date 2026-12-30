import { storeToolOutputImages } from '../../native-chat/agent-session-attachments/tool-output-images'
import type { ToolCallContent } from '../generated/acp-protocol.generated'

/** Store paths of the images a content snapshot holds. */
export function acpToolImagePaths(content: readonly ToolCallContent[]): string[] {
  return storeToolOutputImages(
    content.flatMap((part) =>
      part.type === 'content' && part.content.type === 'image' ? [part.content] : []
    )
  )
}
