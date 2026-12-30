import { MoveHorizontal, Settings } from 'lucide-react'
import { useAppStore } from '../../../store/index'
import { useTranslate } from '@/i18n/use-translate'
import { Button } from '../../ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger
} from '../../ui/dropdown-menu'
import { Tooltip, TooltipContent, TooltipTrigger } from '../../ui/tooltip'
import { getChatWidthOptions } from '../../settings/appearance/chat/chat-appearance-search'
import { writeNativeChatAppearance } from './native-chat-appearance-write'

function ChatWidthOptions(): React.JSX.Element {
  const t = useTranslate()
  const width = useAppStore((state) => state.settings?.nativeChatAppearance?.width ?? 'comfortable')
  return (
    <DropdownMenuRadioGroup value={width}>
      {getChatWidthOptions(t).map((option) => (
        <DropdownMenuRadioItem
          key={option.value}
          value={option.value}
          onSelect={() => {
            void writeNativeChatAppearance((current) => ({ ...current, width: option.value }))
          }}
        >
          {option.label}
        </DropdownMenuRadioItem>
      ))}
    </DropdownMenuRadioGroup>
  )
}

/** The chat width choices as a submenu of another menu. */
export function NativeChatWidthMenu(): React.JSX.Element {
  const t = useTranslate()
  return (
    <DropdownMenuSub>
      <DropdownMenuSubTrigger>
        <MoveHorizontal className="size-4" />
        {t('workspaceBar.chatWidth', 'Chat width')}
      </DropdownMenuSubTrigger>
      <DropdownMenuSubContent>
        <ChatWidthOptions />
      </DropdownMenuSubContent>
    </DropdownMenuSub>
  )
}

export function NativeChatSettingsButton(): React.JSX.Element {
  const t = useTranslate()
  const label = t('components.native-chat.settings', 'Chat settings')

  return (
    <DropdownMenu>
      <Tooltip>
        <TooltipTrigger asChild>
          <DropdownMenuTrigger asChild>
            <Button
              type="button"
              variant="chat-tool-inset"
              size="icon-sm"
              aria-label={label}
              onClick={(event) => event.stopPropagation()}
            >
              <Settings className="size-4" />
            </Button>
          </DropdownMenuTrigger>
        </TooltipTrigger>
        <TooltipContent side="bottom" sideOffset={4}>
          {label}
        </TooltipContent>
      </Tooltip>
      <DropdownMenuContent align="end" onClick={(event) => event.stopPropagation()}>
        <DropdownMenuLabel>{t('settings.appearance.chat.width', 'Width')}</DropdownMenuLabel>
        <ChatWidthOptions />
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
