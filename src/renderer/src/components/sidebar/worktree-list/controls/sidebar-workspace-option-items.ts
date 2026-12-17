import {
  WORKSPACE_SORT_BY_CHOICES,
  type WorkspaceViewChoice
} from '../../../../../../shared/workspace-view/workspace-view-options'
import { translate } from '@/i18n/i18n'
import type { Translate } from '@/i18n/use-translate'

type LocalizedChoice<Id extends string> = {
  id: Id
  readonly label: string
  readonly description: string | null
}

export type SortChoiceId = WorkspaceViewChoice<
  (typeof WORKSPACE_SORT_BY_CHOICES)[number]['id']
>['id']

export const SORT_DISPLAY_ORDER = [
  'recent',
  'name',
  'smart',
  'repo',
  'manual'
] as const satisfies readonly SortChoiceId[]

export function sortChoiceLabel(id: SortChoiceId, t: Translate = translate): string {
  switch (id) {
    case 'recent':
      return t('sidebar.projectPicker.sortRecent', 'Recent')
    case 'name':
      return t('sidebar.projectPicker.sortName', 'Name')
    case 'smart':
      return t('sidebar.projectPicker.sortSmart', 'Smart')
    case 'repo':
      return t('sidebar.projectPicker.sortProject', 'Project')
    case 'manual':
      return t('sidebar.projectPicker.sortManual', 'Manual')
  }
}

export const SORT_OPTIONS: LocalizedChoice<SortChoiceId>[] = WORKSPACE_SORT_BY_CHOICES.map(
  ({ id }) => ({
    id,
    get label() {
      return sortChoiceLabel(id)
    },
    description: null
  })
)
