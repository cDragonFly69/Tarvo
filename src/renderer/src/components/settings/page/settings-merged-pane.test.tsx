// @vitest-environment happy-dom

import { cleanup, render } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { ActiveSettingsSectionProvider, SettingsSection } from '../section-layout/SettingsSection'
import { useAppStore } from '@/store'
import { SettingsMergedChild, SettingsMergedPane } from './settings-merged-pane'
import type { SettingsRenderContext } from './settings-render-context'
import type { SettingsNavSection } from '../navigation/settings-navigation-types'
import { SlidersHorizontal } from 'lucide-react'

const NAV_SECTION: SettingsNavSection = {
  id: 'appearance',
  title: 'Appearance & notifications',
  description: 'Theme, layout, notifications, and floating workspace.',
  icon: SlidersHorizontal,
  group: 'general',
  searchEntries: [{ title: 'Enable notifications' }, { title: 'Voice' }],
  childIds: ['appearance', 'notifications']
}

const FAKE_CONTEXT = {
  navigation: { navSections: [NAV_SECTION] }
} as unknown as SettingsRenderContext

function LegacyPrimary() {
  return (
    <SettingsSection id="appearance" title="Old appearance" description="old" searchEntries={[]}>
      <div data-testid="primary">Primary appearance</div>
    </SettingsSection>
  )
}

function LegacyNotifications() {
  return (
    <SettingsSection
      id="notifications"
      title="Notifications"
      description="Native notifications"
      searchEntries={[{ title: 'Enable notifications' }]}
    >
      <div data-testid="secondary">Notification rows</div>
    </SettingsSection>
  )
}

function renderMergedPage() {
  return render(
    <ActiveSettingsSectionProvider value="appearance">
      <SettingsMergedPane context={FAKE_CONTEXT} id="appearance">
        {(childIds) => (
          <>
            {childIds.includes('appearance') ? <LegacyPrimary /> : null}
            {childIds.includes('notifications') ? (
              <SettingsMergedChild id="notifications">
                <LegacyNotifications />
              </SettingsMergedChild>
            ) : null}
          </>
        )}
      </SettingsMergedPane>
    </ActiveSettingsSectionProvider>
  )
}

afterEach(() => {
  cleanup()
  useAppStore.setState({ settingsSearchQuery: '' } as never)
})

describe('SettingsMergedPane', () => {
  it('renders the primary legacy pane inline without duplicating its section id or header', () => {
    const { container } = renderMergedPage()
    expect(container.querySelectorAll('#appearance')).toHaveLength(1)
    expect(container.textContent).toContain('Appearance & notifications')
    expect(container.textContent).toContain('Primary appearance')
    expect(container.textContent).not.toContain('Old appearance')
    expect(container.querySelector('#notifications')).not.toBeNull()
    expect(container.textContent).toContain('Notification rows')
  })

  it('filters secondary legacy sections by their search entries', () => {
    useAppStore.setState({ settingsSearchQuery: 'Voice' } as never)
    const { container } = renderMergedPage()
    expect(container.querySelector('#appearance')).not.toBeNull()
    expect(container.querySelector('#notifications')).toBeNull()
    expect(container.textContent).toContain('Primary appearance')
  })
})
