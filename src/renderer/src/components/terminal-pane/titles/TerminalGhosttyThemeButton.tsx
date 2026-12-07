import { useEffect } from 'react'
import { Check, Moon, Palette, Sun } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { cn } from '@/lib/class-names'
import { useAppStore } from '@/store'
import { useTranslate } from '@/i18n/use-translate'
import {
  hasTerminalColorOverrides,
  TERMINAL_COLOR_OVERRIDES_SETTING
} from '../../../../../shared/terminal-themes/terminal-color-overrides'
import { TERMINAL_THEME_CATALOG } from '../../../../../shared/terminal-themes/terminal-theme-catalog'
import {
  DEFAULT_TERMINAL_THEME_DARK,
  DEFAULT_TERMINAL_THEME_LIGHT
} from '../../../../../shared/terminal-themes/terminal-theme-selection'

const GHOSTTY_MIGRATION_STORAGE_KEY = 'tavro.terminal.ghosttySurfaceMigratedV2'

const GHOSTTY_DARK_PRESETS = [
  'Ghostty Default Style Dark',
  'Tokyo Night',
  'Catppuccin Mocha',
  'Rose Pine',
  'One Dark',
  'Gruvbox Dark',
  'Ayu Dark',
  'Everforest Dark'
] as const

const GHOSTTY_LIGHT_PRESETS = [
  'Catppuccin Latte',
  'Rose Pine Dawn',
  'Tokyo Night Light',
  'GitHub Light',
  'One Light',
  'Solarized Light'
] as const

function ThemeSwatch({ name }: { name: string }): React.JSX.Element {
  const palette = TERMINAL_THEME_CATALOG[name]
  return (
    <span
      aria-hidden="true"
      className="inline-flex h-4 w-7 shrink-0 items-center justify-center gap-0.5 rounded border border-border/70 px-1"
      style={{ backgroundColor: palette?.background ?? '#1b1e28' }}
    >
      <span
        className="size-1.5 rounded-full"
        style={{ backgroundColor: palette?.green ?? '#b5bd68' }}
      />
      <span
        className="size-1.5 rounded-full"
        style={{ backgroundColor: palette?.blue ?? '#81a2be' }}
      />
      <span
        className="size-1.5 rounded-full"
        style={{ backgroundColor: palette?.magenta ?? '#b294bb' }}
      />
    </span>
  )
}

export function TerminalGhosttyThemeButton(): React.JSX.Element {
  const t = useTranslate()
  const settings = useAppStore((state) => state.settings)
  const updateSettings = useAppStore((state) => state.updateSettings)

  // One-time upgrade for existing profiles still carrying the legacy stark-white Tango light default.
  useEffect(() => {
    if (!settings) {
      return
    }
    try {
      if (window.localStorage.getItem(GHOSTTY_MIGRATION_STORAGE_KEY) === '1') {
        return
      }
      window.localStorage.setItem(GHOSTTY_MIGRATION_STORAGE_KEY, '1')
    } catch {
      return
    }
    if (
      settings.terminalUseSeparateLightTheme &&
      (!settings.terminalThemeLight || settings.terminalThemeLight === 'Builtin Tango Light')
    ) {
      updateSettings({
        terminalUseSeparateLightTheme: false,
        terminalThemeDark: settings.terminalThemeDark || DEFAULT_TERMINAL_THEME_DARK,
        terminalThemeLight: DEFAULT_TERMINAL_THEME_LIGHT,
        ...(hasTerminalColorOverrides(settings, 'dark')
          ? { [TERMINAL_COLOR_OVERRIDES_SETTING.dark]: undefined }
          : {}),
        ...(hasTerminalColorOverrides(settings, 'light')
          ? { [TERMINAL_COLOR_OVERRIDES_SETTING.light]: undefined }
          : {})
      })
    }
  }, [settings, updateSettings])

  const useLight = settings?.terminalUseSeparateLightTheme === true
  const activeTheme = useLight
    ? (settings?.terminalThemeLight ?? DEFAULT_TERMINAL_THEME_LIGHT)
    : (settings?.terminalThemeDark ?? DEFAULT_TERMINAL_THEME_DARK)
  const presets = useLight ? GHOSTTY_LIGHT_PRESETS : GHOSTTY_DARK_PRESETS
  const label = t('components.terminal.ghosttyThemeQuickSwitch', 'Ghostty 终端主题')

  return (
    <Popover>
      <Tooltip>
        <TooltipTrigger asChild>
          <PopoverTrigger asChild>
            <Button
              type="button"
              variant="pane-title"
              size="icon-xs"
              aria-label={label}
              onClick={(event) => event.stopPropagation()}
            >
              <Palette className="size-3" />
            </Button>
          </PopoverTrigger>
        </TooltipTrigger>
        <TooltipContent side="bottom" sideOffset={4}>
          {label}
        </TooltipContent>
      </Tooltip>
      <PopoverContent
        align="end"
        side="bottom"
        sideOffset={8}
        className="w-60 rounded-xl p-2 text-xs shadow-floating"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="mb-2 flex items-center justify-between gap-1 px-1">
          <span className="text-2xs font-semibold text-foreground">{label}</span>
          <div className="inline-flex rounded-md border border-border/70 bg-muted/40 p-0.5">
            <button
              type="button"
              onClick={() => updateSettings({ terminalUseSeparateLightTheme: false })}
              className={cn(
                'inline-flex cursor-pointer items-center gap-1 rounded px-1.5 py-0.5 text-3xs font-medium transition-colors',
                !useLight
                  ? 'bg-background text-foreground shadow-xs'
                  : 'text-muted-foreground hover:text-foreground'
              )}
            >
              <Moon className="size-2.5" />
              {t('components.terminal.ghosttyDarkMode', '深色')}
            </button>
            <button
              type="button"
              onClick={() => updateSettings({ terminalUseSeparateLightTheme: true })}
              className={cn(
                'inline-flex cursor-pointer items-center gap-1 rounded px-1.5 py-0.5 text-3xs font-medium transition-colors',
                useLight
                  ? 'bg-background text-foreground shadow-xs'
                  : 'text-muted-foreground hover:text-foreground'
              )}
            >
              <Sun className="size-2.5" />
              {t('components.terminal.ghosttyLightMode', '浅色')}
            </button>
          </div>
        </div>
        <div className="space-y-0.5">
          {presets.map((name) => {
            const selected = activeTheme === name
            return (
              <button
                key={name}
                type="button"
                onClick={() => {
                  const slot = useLight ? 'light' : 'dark'
                  updateSettings({
                    ...(useLight
                      ? { terminalThemeLight: name, terminalUseSeparateLightTheme: true }
                      : { terminalThemeDark: name, terminalUseSeparateLightTheme: false }),
                    ...(settings && hasTerminalColorOverrides(settings, slot)
                      ? { [TERMINAL_COLOR_OVERRIDES_SETTING[slot]]: undefined }
                      : {})
                  })
                }}
                className={cn(
                  'flex w-full cursor-pointer items-center gap-2 rounded-md px-1.5 py-1.5 text-left text-2xs transition-colors hover:bg-accent',
                  selected && 'bg-accent/80 font-medium text-foreground'
                )}
              >
                <ThemeSwatch name={name} />
                <span className="min-w-0 flex-1 truncate">{name}</span>
                {selected ? <Check className="size-3 shrink-0 text-foreground" /> : null}
              </button>
            )
          })}
        </div>
      </PopoverContent>
    </Popover>
  )
}
