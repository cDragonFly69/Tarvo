// OpenIDEA (Apache-2.0), modified for Tavro. See vendor/openidea/NOTICE.
import { FileSearch, FolderTree, Search, SquareTerminal } from 'lucide-react'
import { useTranslate } from '@/i18n/use-translate'
import { Button } from '@/components/ui/button'
import { ShortcutKeyCombo } from '@/components/ui/ShortcutKeyCombo'

type Actions = { files: () => void; text: () => void; project: () => void; terminal: () => void }
export function EmptyEditor({
  actions,
  showProject
}: {
  actions: Actions
  showProject: boolean
}): React.JSX.Element {
  const t = useTranslate()
  const mac = navigator.userAgent.includes('Mac')
  const mod = mac ? '⌘' : 'Ctrl'
  const hints = [
    { id: 'files', label: t('codeMode.files', 'Go to file'), icon: FileSearch, keys: [mod, 'P'] },
    {
      id: 'text',
      label: t('codeMode.text', 'Find in files'),
      icon: Search,
      keys: [mod, mac ? '⇧' : 'Shift', 'F']
    },
    { id: 'project', label: t('codeMode.project', 'Project'), icon: FolderTree, keys: [mod, 'B'] },
    {
      id: 'terminal',
      label: t('codeMode.terminal', 'New terminal'),
      icon: SquareTerminal,
      keys: [mac ? '⌃' : 'Ctrl', '`']
    }
  ] as const
  return (
    <div className="flex h-full items-center justify-center">
      <dl className="grid max-w-full gap-1 px-2">
        {hints.map((h) => {
          if (h.id === 'project' && !showProject) return null
          return (
            <div key={h.id} className="flex items-center justify-between gap-5">
              <dt>
                <Button variant="ghost" onClick={actions[h.id]}>
                  <h.icon className="size-4 text-muted-foreground" />
                  {h.label}
                </Button>
              </dt>
              <dd className="hidden sm:block">
                <ShortcutKeyCombo keys={[...h.keys]} size="compact" />
              </dd>
            </div>
          )
        })}
      </dl>
    </div>
  )
}
