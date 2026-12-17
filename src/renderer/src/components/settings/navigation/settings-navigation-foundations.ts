import type { MutableRefObject } from 'react'
import type { GlobalSettings } from '../../../../../shared/settings/global-settings-types'
import type { SpeechModelState } from '../../../../../shared/speech/speech-types'
import type { SourceControlAiSettings } from '../../../../../shared/source-control/ai/settings/source-control-ai-settings-types'
import { normalizeSourceControlAiSettings } from '../../../../../shared/source-control/ai/settings/source-control-ai-settings'
import { getDefaultVoiceSettings } from '../../../../../shared/tavro-profiles/constants'
import type {
  SettingsNavSection,
  SettingsNavTarget,
  SettingsNavigationTarget
} from '@/components/settings/navigation/settings-navigation-types'
import type { GeneralSubPage } from '../general/general-sub-pages'
import { resolveGeneralSubPage } from '../general/general-sub-pages'
import {
  resolveSettingsIaChildAnchor,
  resolveSettingsIaSectionRedirect,
  SETTINGS_IA_GROUPS,
  type SettingsIaGroupDefinition
} from './settings-ia-layout'
import type { SettingsDeepLinkTargetWatch } from './settings-deep-link-target-watcher'
import { botSettingsSectionId } from '../bots/bot-settings-section-ids'
import { cancelSettingsListReveal } from '../section-layout/settings-list-scroll'
import { parseSettingsTitleTargetId } from '../section-layout/settings-target-highlight'

export const SETTINGS_NAV_GROUPS = SETTINGS_IA_GROUPS

export type SettingsNavGroupDefinition = SettingsIaGroupDefinition

const SETTINGS_NAV_GROUP_BY_ID = new Map<string, SettingsNavGroupDefinition>(
  SETTINGS_NAV_GROUPS.map((group) => [group.id, group])
)

export const SHORTCUTS_ESCAPE_CONFIRM_TOAST_ID = 'shortcuts-escape-confirm'
export const SHORTCUTS_ESCAPE_CONFIRM_WINDOW_MS = 2200
export const SETTINGS_TARGET_HIGHLIGHT_MS = 3_000

export function getSettingsSectionId(
  pane: SettingsNavTarget,
  repoId: string | null,
  repoIdToRepresentative: Map<string, string>,
  sectionId?: string
): string {
  if (pane === 'bots' && sectionId && resolveSettingsIaChildAnchor('bots', sectionId) === null) {
    return botSettingsSectionId(sectionId)
  }
  if (pane === 'repo' && repoId) {
    // Each project has one pane; map every host’s repo ID to its representative.
    return `repo-${repoIdToRepresentative.get(repoId) ?? repoId}`
  }
  return resolveSettingsIaSectionRedirect(pane)?.sectionId ?? pane
}

export type ResolvedSettingsNavigationTarget = {
  sectionId: string
  scrollTargetId: string
  /** undefined keeps the current sub-page; null returns to the General root. */
  generalSubPage?: GeneralSubPage | null
}

export function resolveSettingsNavigationTarget(
  target: Pick<SettingsNavigationTarget, 'pane' | 'repoId' | 'sectionId'>,
  repoIdToRepresentative: Map<string, string>
): ResolvedSettingsNavigationTarget {
  const paneSectionId = getSettingsSectionId(
    target.pane,
    target.repoId,
    repoIdToRepresentative,
    target.sectionId
  )
  if (
    target.pane === 'bots' &&
    target.sectionId &&
    resolveSettingsIaChildAnchor('bots', target.sectionId) === null
  ) {
    return { sectionId: paneSectionId, scrollTargetId: paneSectionId }
  }
  if (target.pane === 'repo' && target.repoId) {
    return { sectionId: paneSectionId, scrollTargetId: target.sectionId ?? paneSectionId }
  }
  const redirect = resolveSettingsIaSectionRedirect(target.pane)
  if (redirect) {
    if (redirect.generalSubPage) {
      return {
        sectionId: redirect.sectionId,
        scrollTargetId: target.sectionId ?? redirect.anchor ?? redirect.sectionId,
        generalSubPage: redirect.generalSubPage
      }
    }
    return {
      sectionId: redirect.sectionId,
      scrollTargetId: target.sectionId ?? redirect.anchor ?? redirect.sectionId
    }
  }
  return {
    sectionId: paneSectionId,
    scrollTargetId: target.sectionId ?? paneSectionId,
    generalSubPage: target.pane === 'general' ? resolveGeneralSubPage(target.sectionId) : undefined
  }
}

export function resolveSettingsNavigationMcpServerId(
  pane: SettingsNavTarget,
  sectionId: string | undefined
): string | null {
  if (pane !== 'mcp-servers' || !sectionId || sectionId === 'mcp-servers') {
    return null
  }
  // Merged child anchors (plugins) are subsection targets, never MCP server sub-pages.
  return resolveSettingsIaChildAnchor('mcp-servers', sectionId) === null ? sectionId : null
}

export function getFallbackVisibleSection(
  sections: SettingsNavSection[]
): SettingsNavSection | undefined {
  return sections.at(0)
}

export function getSettingsNavGroupDefinitionsForSearch(
  sections: readonly SettingsNavSection[],
  query: string
): readonly SettingsNavGroupDefinition[] {
  if (query.trim() === '') {
    return SETTINGS_NAV_GROUPS
  }
  const seenGroupIds = new Set<string>()
  return sections.flatMap((section) => {
    if (section.id.startsWith('repo-') || seenGroupIds.has(section.group)) {
      return []
    }
    const group = SETTINGS_NAV_GROUP_BY_ID.get(section.group)
    if (!group) {
      return []
    }
    seenGroupIds.add(section.group)
    return [group]
  })
}

export function hasReadyVoiceModel(
  settings: GlobalSettings,
  modelStates: readonly SpeechModelState[]
): boolean {
  const voiceSettings = settings.voice ?? getDefaultVoiceSettings()
  if (
    voiceSettings.sttModel !== '' &&
    modelStates.some((state) => state.id === voiceSettings.sttModel && state.status === 'ready')
  ) {
    return true
  }
  return modelStates.some((state) => state.status === 'ready')
}

export function getSettingsScrollTarget(
  sectionId: string,
  container?: HTMLElement | null
): HTMLElement | null {
  const title = parseSettingsTitleTargetId(sectionId)
  if (title !== null) {
    return (
      (container ?? document).querySelector<HTMLElement>(
        `[data-settings-search-title="${CSS.escape(title)}"]`
      ) ?? (container ? findSettingsRowByVisibleTitle(title, container) : null)
    )
  }
  return (
    container?.querySelector<HTMLElement>(`[data-settings-section="${CSS.escape(sectionId)}"]`) ??
    document.getElementById(sectionId)
  )
}

// Rows not wrapped in SearchableSetting are found by the label they render.
function findSettingsRowByVisibleTitle(title: string, root: HTMLElement): HTMLElement | null {
  const wanted = title.trim().toLowerCase()
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const element = node.parentElement
    // The pane's own h2 heading is not a setting row.
    if (node.textContent?.trim().toLowerCase() !== wanted || !element || element.closest('h2')) {
      continue
    }
    // A group title stands for its whole card, not the heading text.
    const groupCard = element
      .closest('[data-settings-group-heading]')
      ?.closest('[data-settings-group]')
      ?.querySelector<HTMLElement>('[data-settings-group-card]')
    // Free-form card content has no row; the card stands in rather than the bare label.
    return (
      groupCard ??
      element.closest<HTMLElement>('[data-settings-row]') ??
      element.closest<HTMLElement>('[data-settings-group-card]') ??
      element
    )
  }
  return null
}

function hasNestedScroller(target: HTMLElement, container: HTMLElement): boolean {
  for (let node = target.parentElement; node && node !== container; node = node.parentElement) {
    const overflowY = getComputedStyle(node).overflowY
    if ((overflowY === 'auto' || overflowY === 'scroll') && node.scrollHeight > node.clientHeight) {
      return true
    }
  }
  return false
}

export function scrollSubsectionIntoView(targetId: string, container?: HTMLElement | null): void {
  cancelSettingsListReveal()
  // Whole-pane swaps need inner scrolling only when the pane exceeds the viewport.
  const target = getSettingsScrollTarget(targetId, container)
  if (!target) {
    return
  }
  // A target inside its own scroll area (the Shortcuts list) needs every scroller moved, not just the page.
  if (!container || hasNestedScroller(target, container)) {
    target.scrollIntoView({ block: container ? 'center' : 'start' })
    return
  }
  const containerRect = container.getBoundingClientRect()
  const targetRect = target.getBoundingClientRect()
  const targetTop = targetRect.top - containerRect.top + container.scrollTop
  const maxScrollTop = Math.max(0, container.scrollHeight - container.clientHeight)
  container.scrollTo({ top: Math.min(Math.max(0, targetTop - 16), maxScrollTop) })
}

export function readSourceControlAiSettings(settings: GlobalSettings): SourceControlAiSettings {
  return normalizeSourceControlAiSettings(settings.sourceControlAi, settings.commitMessageAi)
}

export function cancelPendingSettingsSubsectionScrollFrame(
  frameRef: MutableRefObject<number | null>
): void {
  if (frameRef.current !== null) {
    cancelAnimationFrame(frameRef.current)
    frameRef.current = null
  }
}

export function cancelPendingSettingsDeepLinkTargetWatch(
  watchRef: MutableRefObject<SettingsDeepLinkTargetWatch | null>
): void {
  watchRef.current?.cancel()
  watchRef.current = null
}

export function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) {
    return false
  }
  if (target.isContentEditable) {
    return true
  }
  const tag = target.tagName
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT'
}
