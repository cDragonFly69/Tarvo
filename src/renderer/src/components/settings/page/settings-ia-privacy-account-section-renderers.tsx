import type React from 'react'
import { useState } from 'react'
import { ChevronRight } from 'lucide-react'
import { cn } from '@/lib/class-names'
import type { Translate } from '@/i18n/use-translate'
import { useTranslate } from '@/i18n/use-translate'
import { useSettingsTargetReveal } from '../section-layout/settings-target-highlight'
import type { SettingsRenderContext } from './settings-render-context'
import { hasMergedChild, SettingsMergedChild, SettingsMergedPane } from './settings-merged-pane'
import {
  renderArtifactsSettingsSection,
  renderMobileSettingsSection,
  renderShareSkillsSettingsSection,
  renderSharedLinksSettingsSection,
  renderTavroAccountSettingsSection
} from './settings-setup-workflow-section-renderers'
import { renderStatsSettingsSection } from './settings-interface-secondary-section-renderers'
import {
  renderBrowserSettingsSection,
  renderMobileEmulatorSettingsSection
} from './settings-interface-primary-section-renderers'
import {
  renderAdvancedSettingsSection,
  renderDevSettingsSection,
  renderExperimentalSettingsSection
} from './settings-advanced-section-renderers'
import {
  renderDeveloperPermissionsSettingsSection,
  renderPrivacySettingsSection
} from './settings-remote-security-section-renderers'
import { SETTINGS_IA_LOW_FREQUENCY_CHILD_IDS } from '../navigation/settings-ia-layout'

export function renderTavroAccountIaSettingsSection(
  context: SettingsRenderContext,
  t: Translate
): React.JSX.Element {
  return (
    <SettingsMergedPane context={context} id="tavro-account">
      {(childIds) => (
        <>
          {hasMergedChild(childIds, 'tavro-account')
            ? renderTavroAccountSettingsSection(context, t)
            : null}
          {hasMergedChild(childIds, 'stats') ? (
            <SettingsMergedChild id="stats">
              {renderStatsSettingsSection(context, t)}
            </SettingsMergedChild>
          ) : null}
          {hasMergedChild(childIds, 'artifacts') ? (
            <SettingsMergedChild id="artifacts">
              {renderArtifactsSettingsSection(context, t)}
            </SettingsMergedChild>
          ) : null}
          {hasMergedChild(childIds, 'share-skills') ? (
            <SettingsMergedChild id="share-skills">
              {renderShareSkillsSettingsSection(context, t)}
            </SettingsMergedChild>
          ) : null}
          {hasMergedChild(childIds, 'shared-links') ? (
            <SettingsMergedChild id="shared-links">
              {renderSharedLinksSettingsSection(context, t)}
            </SettingsMergedChild>
          ) : null}
        </>
      )}
    </SettingsMergedPane>
  )
}

export function SettingsIaLowFrequencyDisclosure({
  query,
  children
}: {
  query: string
  children: React.ReactNode
}): React.JSX.Element {
  const t = useTranslate()
  const [open, setOpen] = useState(false)
  const forceOpen = query.trim() !== ''
  const expanded = open || forceOpen
  const revealRef = useSettingsTargetReveal<HTMLDivElement>(() => setOpen(true))
  return (
    <div
      ref={revealRef}
      data-settings-low-frequency-disclosure=""
      className="border-t border-border/70 pt-4"
    >
      <button
        type="button"
        aria-expanded={expanded}
        disabled={forceOpen}
        onClick={() => setOpen((previous) => !previous)}
        className={cn(
          'flex w-full items-center gap-2 rounded-md text-left text-sm font-semibold text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring/50 disabled:cursor-default'
        )}
      >
        <ChevronRight
          className={cn(
            'size-3.5 shrink-0 text-muted-foreground transition-transform',
            expanded && 'rotate-90'
          )}
        />
        <span className="flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-0.5 py-1.5">
          <span>{t('settings.ia.advanced.moreSettingsTitle', 'More settings')}</span>
          <span className="text-xs font-normal text-muted-foreground">
            {t(
              'settings.ia.advanced.moreSettingsDescription',
              'Mobile, built-in browser, and mobile emulator'
            )}
          </span>
        </span>
      </button>
      <div hidden={!expanded} className="mt-5 space-y-8">
        {children}
      </div>
    </div>
  )
}

export function renderAdvancedIaSettingsSection(
  context: SettingsRenderContext,
  t: Translate
): React.JSX.Element {
  const { model } = context
  return (
    <SettingsMergedPane context={context} id="advanced">
      {(childIds) => {
        const lowFrequencyChildIds = SETTINGS_IA_LOW_FREQUENCY_CHILD_IDS.filter((childId) =>
          hasMergedChild(childIds, childId)
        )
        return (
          <>
            {hasMergedChild(childIds, 'developer-permissions') ? (
              <SettingsMergedChild id="developer-permissions">
                {renderDeveloperPermissionsSettingsSection(context, t)}
              </SettingsMergedChild>
            ) : null}
            {hasMergedChild(childIds, 'privacy') ? (
              <SettingsMergedChild id="privacy">
                {renderPrivacySettingsSection(context, t)}
              </SettingsMergedChild>
            ) : null}
            {hasMergedChild(childIds, 'advanced')
              ? renderAdvancedSettingsSection(context, t)
              : null}
            {hasMergedChild(childIds, 'experimental') ? (
              <SettingsMergedChild id="experimental">
                {renderExperimentalSettingsSection(context, t)}
              </SettingsMergedChild>
            ) : null}
            {lowFrequencyChildIds.length > 0 ? (
              <SettingsIaLowFrequencyDisclosure query={model.settingsSearchQuery}>
                {hasMergedChild(childIds, 'mobile') ? (
                  <SettingsMergedChild id="mobile">
                    {renderMobileSettingsSection(context, t)}
                  </SettingsMergedChild>
                ) : null}
                {hasMergedChild(childIds, 'browser') ? (
                  <SettingsMergedChild id="browser">
                    {renderBrowserSettingsSection(context, t)}
                  </SettingsMergedChild>
                ) : null}
                {hasMergedChild(childIds, 'mobile-emulator') ? (
                  <SettingsMergedChild id="mobile-emulator">
                    {renderMobileEmulatorSettingsSection(context, t)}
                  </SettingsMergedChild>
                ) : null}
              </SettingsIaLowFrequencyDisclosure>
            ) : null}
            {hasMergedChild(childIds, 'dev') ? (
              <SettingsMergedChild id="dev">
                {renderDevSettingsSection(context, t)}
              </SettingsMergedChild>
            ) : null}
          </>
        )
      }}
    </SettingsMergedPane>
  )
}
