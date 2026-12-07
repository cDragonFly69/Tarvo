import { useId, type FormEvent } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { useTranslate } from '@/i18n/use-translate'
import type { KnowledgeSaveInput } from '../../../../shared/dravion-tools/knowledge-contract'

export function KnowledgeEditor({
  draft,
  saving,
  error,
  onChange,
  onSubmit,
  onCancel
}: {
  draft: KnowledgeSaveInput
  saving: boolean
  error: string | null
  onChange: (draft: KnowledgeSaveInput) => void
  onSubmit: (event: FormEvent) => void
  onCancel: () => void
}) {
  const t = useTranslate()
  const titleId = useId()
  const bodyId = useId()
  return (
    <form onSubmit={onSubmit} className="mx-auto flex max-w-3xl flex-col gap-4 px-5 py-6 @2xl:px-8">
      <h2 className="text-lg font-semibold">
        {draft.expectedRevision
          ? t('dravionTools.notes.editCard', 'Edit card')
          : t('dravionTools.notes.add', 'Add note')}
      </h2>
      <div className="space-y-1.5 text-sm">
        <label htmlFor={titleId}>{t('dravionTools.notes.title', 'Title')}</label>
        <Input
          id={titleId}
          value={draft.title}
          autoFocus
          maxLength={1000}
          required
          onChange={(event) => onChange({ ...draft, title: event.target.value })}
        />
      </div>
      <div className="space-y-1.5 text-sm">
        <label htmlFor={bodyId}>{t('dravionTools.notes.body', 'Body (Markdown)')}</label>
        <Textarea
          id={bodyId}
          value={draft.body}
          required
          variant="code"
          className="min-h-48 resize-y"
          onChange={(event) => onChange({ ...draft, body: event.target.value })}
        />
      </div>
      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : null}
      <div className="flex justify-end gap-2">
        <Button type="button" variant="ghost" disabled={saving} onClick={onCancel}>
          {t('dravionTools.cancel', 'Cancel')}
        </Button>
        <Button
          type="submit"
          className="w-20"
          disabled={saving || !draft.title.trim() || !draft.body.trim()}
        >
          {saving ? t('dravionTools.notes.saving', 'Saving') : t('dravionTools.notes.save', 'Save')}
        </Button>
      </div>
    </form>
  )
}
