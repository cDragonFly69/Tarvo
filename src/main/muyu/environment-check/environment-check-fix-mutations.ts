/**
 * 根据一键修复将要执行的系统动作，规划需要预先备份的原始配置目标。
 */
import type { MuyuEnvironmentCheckItemId } from '../../../shared/muyu/environment-check/environment-check-types'
import type { MuyuFixMutation } from './environment-check-backup'

export type EnvironmentFixMutationPlan = {
  platform: NodeJS.Platform
  fixTimezone: boolean
  fixRegion: boolean
  fixLanguage: boolean
  fixLocationServices: boolean
  locationServiceItems: MuyuEnvironmentCheckItemId[]
  hasTargetTimezone: boolean
  hasTargetLocale: boolean
}

export function planEnvironmentFixMutations(plan: EnvironmentFixMutationPlan): MuyuFixMutation[] {
  const {
    platform,
    fixTimezone,
    fixRegion,
    fixLanguage,
    fixLocationServices,
    locationServiceItems,
    hasTargetTimezone,
    hasTargetLocale
  } = plan
  const targetTimezone = hasTargetTimezone
  const targetLocale = hasTargetLocale
  const mutations: MuyuFixMutation[] = []
  if (platform === 'darwin') {
    if (fixTimezone && targetTimezone) {
      mutations.push({ itemId: 'timezone', op: 'macos-timezone' })
    }
    if ((fixRegion || fixLanguage) && targetLocale) {
      const owner: MuyuEnvironmentCheckItemId = fixRegion ? 'location-match' : 'system-language'
      mutations.push({ itemId: owner, op: 'macos-default-apple-locale' })
      mutations.push({ itemId: owner, op: 'macos-default-apple-country' })
    }
    if (fixLanguage && targetLocale) {
      mutations.push({ itemId: 'system-language', op: 'macos-default-apple-languages' })
    }
  } else if (platform === 'win32') {
    if (fixLocationServices) {
      for (const itemId of locationServiceItems) {
        mutations.push({ itemId, op: 'windows-registry-location' })
      }
    }
    if (fixRegion && targetLocale) {
      mutations.push({ itemId: 'location-match', op: 'windows-registry-geo-name' })
      mutations.push({ itemId: 'location-match', op: 'windows-registry-geo-nation' })
    }
    if (fixTimezone && targetTimezone) {
      mutations.push({ itemId: 'timezone', op: 'windows-timezone' })
    }
  } else {
    if (fixLocationServices) {
      for (const itemId of locationServiceItems) {
        mutations.push({ itemId, op: 'linux-gsettings-location' })
      }
    }
    if (fixTimezone && targetTimezone) {
      mutations.push({ itemId: 'timezone', op: 'linux-timezone' })
    }
    if ((fixRegion || fixLanguage) && targetLocale) {
      if (fixRegion) {
        mutations.push({ itemId: 'location-match', op: 'linux-locale' })
      }
      if (fixLanguage) {
        mutations.push({ itemId: 'system-language', op: 'linux-locale' })
      }
    }
  }
  return mutations
}
