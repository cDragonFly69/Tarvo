import { X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog'
import { useTranslate } from '@/i18n/use-translate'
import type { NativeChatVisualTheme } from '../../../../../../shared/native-chat/visuals/native-chat-visual-shell'
import { NativeChatVisualFrame } from './NativeChatVisualFrame'
import type { NativeChatVisualDocument } from './native-chat-visual-read-client'

const PREVIEW_RESERVED_HEIGHT = 320
const PREVIEW_MAX_HEIGHT = 12_000

/** Large in-app preview of a `::tavro-visual` document, in the same sandboxed shell as the inline frame. */
export function NativeChatVisualPreviewDialog({
  open,
  onOpenChange,
  document: visual,
  title,
  theme,
  onImageOpen
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  document: NativeChatVisualDocument
  title: string
  theme: NativeChatVisualTheme
  onImageOpen: (src: string) => void
}): React.JSX.Element {
  const t = useTranslate()
  const closeLabel = t('components.native-chat.visualPreviewClose', 'Close preview')
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        aria-describedby={undefined}
        showCloseButton={false}
        surface="panel"
        data-native-chat-visual-preview-dialog=""
        className="w-[min(95vw,1440px)] max-w-none sm:max-w-none"
      >
        <div className="flex min-w-0 flex-col">
          <div className="flex min-w-0 items-center justify-between gap-3 px-4 py-3">
            <div className="min-w-0 flex-1">
              <DialogTitle size="compact">{title}</DialogTitle>
            </div>
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              aria-label={closeLabel}
              onClick={() => onOpenChange(false)}
            >
              <X />
            </Button>
          </div>
          <div
            data-native-chat-visual-preview=""
            className="mx-4 mb-4 max-h-[calc(92dvh-7rem)] overflow-auto rounded-md border border-border/70 bg-background scrollbar-sleek"
          >
            <div className="p-3 sm:p-5">
              <NativeChatVisualFrame
                document={visual}
                title={title}
                theme={theme}
                reservedHeight={PREVIEW_RESERVED_HEIGHT}
                maxHeight={PREVIEW_MAX_HEIGHT}
                onRetired={() => onOpenChange(false)}
                onImageOpen={onImageOpen}
              />
            </div>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  )
}
