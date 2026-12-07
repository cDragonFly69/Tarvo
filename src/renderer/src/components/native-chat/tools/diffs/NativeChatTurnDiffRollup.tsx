import { ChevronRight } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { useTranslate } from '@/i18n/use-translate'
import { NATIVE_CHAT_TURN_DIFF_SETTING_SECTION_ID } from '../../../settings/chat/native-chat-turn-diff-setting-target'
import { DiffLineCounts } from '../../../right-sidebar/source-control/listing/diff-line-counts'
import { NativeChatDiffCard } from './NativeChatDiffCard'
import { useIsAntigravityNativeChat } from '../../native-chat-agent-context'
import { AntigravityFileIcon } from '../../antigravity/AntigravityFileIcon'
import { NativeChatExpandable } from '../../messages/disclosure/NativeChatExpandable'
import {
  NativeChatCardHideButton,
  NATIVE_CHAT_HIDEABLE_CARD_CLASS
} from '../../messages/disclosure/NativeChatCardHideButton'
import { useNativeChatDisclosure } from '../../messages/disclosure/native-chat-disclosure-store'
import { nativeChatEditFileBaseName } from '../../../../../../shared/native-chat/tools/native-chat-edit-model'
import {
  nativeChatTurnDiffEditFile,
  NATIVE_CHAT_TURN_DIFF_FILE_LIMIT,
  type NativeChatTurnDiff,
  type NativeChatTurnDiffFile
} from '../../../../../../shared/native-chat/tools/native-chat-turn-diffs'

function TurnDiffFilePatches({ file }: { file: NativeChatTurnDiffFile }): React.JSX.Element {
  return (
    <div className="pl-2">
      {file.edits.map((edit) => {
        const patch = nativeChatTurnDiffEditFile(edit)
        return patch ? (
          <NativeChatDiffCard
            key={`${edit.target.messageId}:${edit.target.editKey}:${edit.fileIndex}`}
            file={patch}
            initialOpen
            disclosureKey={`turn-diff-card:${edit.target.messageId}:${edit.target.editKey}:${edit.fileIndex}`}
          />
        ) : null
      })}
    </div>
  )
}

function TurnDiffFileRow({ file }: { file: NativeChatTurnDiffFile }): React.JSX.Element {
  const isAntigravity = useIsAntigravityNativeChat()
  const name = nativeChatEditFileBaseName(file.path)
  const disclosureKey = `turn-diff:${file.edits[0]?.target.messageId}:${file.path}`
  const { open, setOpen } = useNativeChatDisclosure(disclosureKey, false)
  return (
    <div>
      <Button
        variant="ghost"
        size="xs"
        className="w-full min-w-0 justify-start"
        aria-expanded={open}
        aria-label={`${file.path} +${file.added} -${file.removed}`}
        title={file.path}
        onClick={() => setOpen(!open)}
      >
        <ChevronRight
          aria-hidden
          className={open ? 'size-3.5 shrink-0 rotate-90' : 'size-3.5 shrink-0'}
        />
        {isAntigravity ? <AntigravityFileIcon filePath={file.path} /> : null}
        <span
          data-turn-diff-name=""
          className="max-w-2/3 shrink-0 truncate font-mono text-chat-foreground"
        >
          {name}
        </span>
        <span
          aria-hidden
          data-turn-diff-dir=""
          className="min-w-0 flex-1 truncate text-right font-mono"
        >
          {file.path.slice(0, -name.length)}
        </span>
        <DiffLineCounts added={file.added} removed={file.removed} />
      </Button>
      <NativeChatExpandable open={open}>
        <TurnDiffFilePatches file={file} />
      </NativeChatExpandable>
    </div>
  )
}

export function NativeChatTurnDiffRollup({
  diff
}: {
  diff: NativeChatTurnDiff
}): React.JSX.Element {
  const t = useTranslate()
  const disclosure = useNativeChatDisclosure(
    `turn-diff-summary:${diff.files[0]?.edits[0]?.target.messageId}`,
    false
  )
  const { open: showAll, setOpen: setShowAll } = useNativeChatDisclosure(
    `turn-diff-files:${diff.files[0]?.edits[0]?.target.messageId}`,
    false
  )
  const files = showAll ? diff.files : diff.files.slice(0, NATIVE_CHAT_TURN_DIFF_FILE_LIMIT)
  const remaining = diff.files.length - files.length
  return (
    <div className={`${NATIVE_CHAT_HIDEABLE_CARD_CLASS} text-xs text-chat-foreground-faint`}>
      <Collapsible
        open={disclosure.open}
        onOpenChange={disclosure.setOpen}
        data-turn-diff-rollup=""
      >
        <div className="flex min-w-0 items-center gap-1.5">
          <CollapsibleTrigger asChild>
            <button
              type="button"
              className="group flex min-h-7 min-w-0 items-center gap-1.5 rounded-md px-1 text-left hover:bg-accent/20 hover:text-chat-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
            >
              <ChevronRight
                aria-hidden
                className="size-3.5 shrink-0 transition-transform group-data-[state=open]:rotate-90 motion-reduce:transition-none"
              />
              <span className="min-w-0 truncate">
                {t('components.native-chat.turnDiff.changedFiles', '{{count}} changed files', {
                  count: diff.files.length,
                  defaultValue_one: '{{count}} changed file'
                })}
              </span>
              <DiffLineCounts added={diff.added} removed={diff.removed} />
              {diff.truncated ? (
                <span>{t('components.native-chat.turnDiff.partial', 'Partial diff')}</span>
              ) : null}
            </button>
          </CollapsibleTrigger>
          <NativeChatCardHideButton
            updates={{ nativeChatTurnDiffSummary: false }}
            settingSectionId={NATIVE_CHAT_TURN_DIFF_SETTING_SECTION_ID}
            hiddenMessage={t(
              'components.native-chat.turnDiff.hidden',
              "Tavro won't show turn diffs anymore"
            )}
          />
        </div>
        <CollapsibleContent animation="height">
          <div className="space-y-1 rounded-lg border border-chat-code-border bg-chat-code-surface/55 p-2.5">
            {files.map((file) => (
              <TurnDiffFileRow key={file.path} file={file} />
            ))}
            {remaining > 0 ? (
              <Button variant="ghost" size="xs" onClick={() => setShowAll(true)}>
                {t('components.native-chat.turnDiff.showMoreFiles', 'Show {{count}} more', {
                  count: remaining
                })}
              </Button>
            ) : null}
          </div>
        </CollapsibleContent>
      </Collapsible>
    </div>
  )
}
