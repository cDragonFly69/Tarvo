import { CommandDialog, CommandInput, CommandList, CommandItem } from '@/components/ui/command'
import { useTranslate } from '@/i18n/use-translate'
export function CodeCommands({
  open,
  setCommands,
  palette
}: {
  open: boolean
  setCommands: (open: boolean) => void
  palette: readonly (readonly [string, () => void])[]
}) {
  const t = useTranslate()
  return (
    <CommandDialog open={open} onOpenChange={setCommands}>
      <CommandInput placeholder={t('codeMode.commands', 'Commands')} />
      <CommandList>
        {palette.map(([label, run]) => (
          <CommandItem
            key={label}
            onSelect={() => {
              setCommands(false)
              run()
            }}
          >
            {label}
          </CommandItem>
        ))}
      </CommandList>
    </CommandDialog>
  )
}
