import {
  WORKSPACE_SORT_BY_CHOICES,
  type WorkspaceViewChoice
} from '../../../../../../shared/workspace-view/workspace-view-options'
import { translate } from '@/i18n/i18n'

type LocalizedChoice<Id extends string> = {
  id: Id
  readonly label: string
  readonly description: string | null
}

type SortChoiceId = WorkspaceViewChoice<(typeof WORKSPACE_SORT_BY_CHOICES)[number]['id']>['id']

const SORT_LABELS: Record<SortChoiceId, () => string> = {
  recent: () => translate('sidebar.projectPicker.sortRecent', 'Recent'),
  name: () => translate('sidebar.projectPicker.sortName', 'Name'),
  smart: () => translate('sidebar.projectPicker.sortSmart', 'Smart'),
  repo: () => translate('sidebar.projectPicker.sortProject', 'Project'),
  manual: () => translate('sidebar.projectPicker.sortManual', 'Manual')
}

export const SORT_OPTIONS: LocalizedChoice<SortChoiceId>[] = WORKSPACE_SORT_BY_CHOICES.map(
  ({ id }) => ({
    id,
    get label() {
      return SORT_LABELS[id]()
    },
    description: null
  })
)
