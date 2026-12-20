import React from 'react'
import {
  BarChart3,
  BookOpen,
  CalendarClock,
  CircleHelp,
  Files,
  LayoutGrid,
  ListChecks,
  Settings,
  Smartphone
} from 'lucide-react'
import { useAppStore } from '@/store/index'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger
} from '@/components/ui/dropdown-menu'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useShortcutKeyDetails } from '@/lib/keyboard/useShortcutLabel'
import { ShortcutKeyCombo } from '@/components/ui/ShortcutKeyCombo'
import { useTranslate } from '@/i18n/use-translate'
import { useTavroToolDestinations } from '@/components/tavro-tools/TavroToolsNavigation'
import { openT3UsageModal } from '@/components/stats/t3-code/T3UsageModal'
import { useHelpMenuController } from './help-menu-controller'

export function SettingsTooltipLabel(): React.JSX.Element {
  const t = useTranslate()
  const settingsShortcut = useShortcutKeyDetails('app.settings')
  return (
    <>
      {t('auto.components.sidebar.SidebarSettingsHelpMenu.a428c25998', 'Settings')}
      {settingsShortcut.keys.length > 0 ? (
        <ShortcutKeyCombo
          keys={settingsShortcut.keys}
          doubleTap={settingsShortcut.doubleTap}
          className="gap-0.5"
          keyCapClassName="min-w-0 border-background/20 bg-background/10 px-1 py-0 text-[10px] text-background shadow-none"
          separatorClassName="text-[10px] text-background/70"
        />
      ) : null}
    </>
  )
}

export function SidebarSettingsHelpMenu(): React.JSX.Element {
  const t = useTranslate()
  const openSettingsPage = useAppStore((s) => s.openSettingsPage)
  const openAutomationsPage = useAppStore((s) => s.openAutomationsPage)
  const openArtifactsPage = useAppStore((s) => s.openArtifactsPage)
  const openSkillsPage = useAppStore((s) => s.openSkillsPage)
  const openMobilePage = useAppStore((s) => s.openMobilePage)
  const openTaskPage = useAppStore((s) => s.openTaskPage)
  const toolDestinations = useTavroToolDestinations()
  const helpController = useHelpMenuController()

  return (
    <div className="flex items-center gap-1">
      <Tooltip>
        <TooltipTrigger asChild>
          <Button
            variant="ghost"
            size="icon-sm"
            type="button"
            aria-label={t('auto.components.sidebar.SidebarSettingsHelpMenu.a428c25998', 'Settings')}
            className="text-muted-foreground"
            onClick={openSettingsPage}
          >
            <Settings className="size-4" />
          </Button>
        </TooltipTrigger>
        <TooltipContent side="top" sideOffset={4} className="flex items-center gap-1.5">
          <SettingsTooltipLabel />
        </TooltipContent>
      </Tooltip>
      <DropdownMenu>
        <Tooltip>
          <TooltipTrigger asChild>
            <DropdownMenuTrigger asChild>
              <Button
                variant="ghost"
                size="icon-sm"
                type="button"
                aria-label={t('sidebar.toolbar.toolsMenu', 'Tools & pages')}
                className="text-muted-foreground"
              >
                <LayoutGrid className="size-4" />
              </Button>
            </DropdownMenuTrigger>
          </TooltipTrigger>
          <TooltipContent side="top" sideOffset={4}>
            {t('sidebar.toolbar.toolsMenu', 'Tools & pages')}
          </TooltipContent>
        </Tooltip>
        <DropdownMenuContent side="top" align="start" sideOffset={6} className="w-52">
          <DropdownMenuLabel className="text-xs text-muted-foreground">
            {t('sidebar.toolbar.toolsMenu', 'Tools & pages')}
          </DropdownMenuLabel>
          {toolDestinations.map(({ id, label, Icon, onSelect }) => (
            <DropdownMenuItem key={id} onSelect={onSelect}>
              <Icon className="size-4" />
              <span>{label}</span>
            </DropdownMenuItem>
          ))}
          {toolDestinations.length > 0 ? <DropdownMenuSeparator /> : null}
          <DropdownMenuItem onSelect={openAutomationsPage}>
            <CalendarClock className="size-4" />
            <span>{t('auto.components.sidebar.SidebarNav.f323383e9a', 'Automations')}</span>
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={openSkillsPage}>
            <BookOpen className="size-4" />
            <span>{t('auto.components.sidebar.SidebarNav.skills', 'Skills')}</span>
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={openArtifactsPage}>
            <Files className="size-4" />
            <span>{t('auto.components.sidebar.SidebarNav.artifacts', 'Artifacts')}</span>
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => openTaskPage()}>
            <ListChecks className="size-4" />
            <span>{t('sidebar.nav.tasks', 'Tasks')}</span>
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={openMobilePage}>
            <Smartphone className="size-4" />
            <span>{t('auto.components.sidebar.SidebarNav.1b5c41caee', 'Tavro Mobile')}</span>
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => openT3UsageModal('cost')}>
            <BarChart3 className="size-4" />
            <span>{t('t3Usage.openOverview', 'Open usage overview')}</span>
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuSub>
            <DropdownMenuSubTrigger>
              <CircleHelp className="size-4" />
              <span>{t('auto.components.sidebar.SidebarSettingsHelpMenu.2991a0106c', 'Help')}</span>
            </DropdownMenuSubTrigger>
            <DropdownMenuSubContent className="w-52">{helpController.items}</DropdownMenuSubContent>
          </DropdownMenuSub>
          <DropdownMenuItem onSelect={openSettingsPage}>
            <Settings className="size-4" />
            <span>
              {t('auto.components.sidebar.SidebarSettingsHelpMenu.a428c25998', 'Settings')}
            </span>
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  )
}
