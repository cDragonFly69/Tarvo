import type React from 'react'
import {
  ActiveSettingsSectionProvider,
  MergedSettingsParentIdContext,
  SettingsSection
} from '../section-layout/SettingsSection'
import { getSettingsSectionSearchEntries } from '../search/settings-search'
import type { SettingsRenderContext } from './settings-render-context'

type SettingsMergedPaneProps = {
  context: SettingsRenderContext
  id: string
  bodyClassName?: string
  forceVisible?: boolean
  headerAction?: React.ReactNode
  hideHeader?: boolean
  children: React.ReactNode | ((childIds: string[]) => React.ReactNode)
}

/** One IA entry page; its primary legacy pane renders inline without a duplicate section id. */
export function SettingsMergedPane({
  context,
  id,
  bodyClassName,
  forceVisible,
  headerAction,
  hideHeader,
  children
}: SettingsMergedPaneProps): React.JSX.Element | null {
  const section = context.navigation.navSections.find((entry) => entry.id === id)
  const childIds = section?.childIds ?? []
  return (
    <SettingsSection
      id={id}
      title={section?.title ?? id}
      description={section?.description ?? ''}
      searchEntries={section ? getSettingsSectionSearchEntries(section) : []}
      bodyClassName={bodyClassName}
      forceVisible={forceVisible}
      headerAction={headerAction}
      hideHeader={hideHeader}
    >
      <MergedSettingsParentIdContext.Provider value={id}>
        {typeof children === 'function' ? children(childIds) : children}
      </MergedSettingsParentIdContext.Provider>
    </SettingsSection>
  )
}

export function hasMergedChild(childIds: readonly string[], childId: string): boolean {
  return childIds.includes(childId)
}

export function SettingsMergedChild({
  id,
  children
}: {
  id: string
  children: React.ReactNode
}): React.JSX.Element {
  return <ActiveSettingsSectionProvider value={id}>{children}</ActiveSettingsSectionProvider>
}
