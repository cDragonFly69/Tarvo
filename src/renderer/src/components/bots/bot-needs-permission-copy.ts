import type { Translate } from '@/i18n/use-translate'

/** "Permission · Bash" when the tool is known, else what any approval says. */
export function botNeedPermissionLabel(t: Translate, tool: string | null): string {
  return tool
    ? t('bots.needs.permissionTool', 'Permission · {{tool}}', { tool })
    : t('bots.needs.permission', 'Permission needed')
}
