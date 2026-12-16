import { cn } from '@/lib/class-names'
import { NativeChatBrandIcon } from './session/options/controls/NativeChatModelIcon'
import {
  agentModelBrand,
  nativeChatModelBrand
} from './session/options/controls/native-chat-model-brand'
import { useNativeChatLinkClick } from './links/actions/native-chat-link-click-context'

export function WorkerMentionChip({
  name,
  id,
  selected,
  spokenLabel
}: {
  name: string
  id: string
  selected?: boolean
  spokenLabel?: string
}): React.JSX.Element {
  const open = useNativeChatLinkClick()
  const [provider, model] = name.split(' · ')
  const agent = agentModelBrand(provider)
  const brand = agent === 'other' ? nativeChatModelBrand(model) : agent
  const effort = / \(([^()]+)\)$/.exec(name)
  const label = effort ? name.slice(0, effort.index) : name
  const href = `worker:${id}`
  const props = {
    'data-native-chat-worker-mention': id,
    'data-selected': selected,
    title: `@${name}`,
    className: cn(
      'inline-flex max-w-full items-center gap-1 rounded-md bg-current/10 px-1.5 py-0.5 align-baseline text-xs font-medium leading-4 text-inherit! no-underline! transition-colors hover:bg-current/15 focus-visible:ring-2 focus-visible:ring-ring data-[selected=true]:ring-1 data-[selected=true]:ring-ring',
      selected === undefined && open && 'cursor-pointer'
    )
  }
  const content = (
    <>
      {spokenLabel && <span className="sr-only">{spokenLabel}</span>}
      <span
        aria-hidden="true"
        className="flex size-3.5 shrink-0 items-center justify-center"
        data-worker-brand={brand}
      >
        <NativeChatBrandIcon brand={brand} size={13} />
      </span>
      <span aria-hidden={spokenLabel ? true : undefined} className="truncate">
        {label}
      </span>
      {effort && (
        <span aria-hidden={spokenLabel ? true : undefined} className="truncate text-2xs opacity-70">
          {effort[1]}
        </span>
      )}
    </>
  )
  if (selected !== undefined || !open) {
    return <span {...props}>{content}</span>
  }
  const activate = (event: React.MouseEvent<HTMLAnchorElement>): void => {
    event.preventDefault()
    event.stopPropagation()
    open(event, href)
  }
  return (
    <a
      {...props}
      href={href}
      onClick={activate}
      onAuxClick={(event) => {
        if (event.button === 1) {
          activate(event)
        }
      }}
    >
      {content}
    </a>
  )
}
