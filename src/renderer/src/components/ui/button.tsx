import * as React from 'react'
import { cva, type VariantProps } from 'class-variance-authority'
import * as Slot from 'radix-ui/slot'

import { cn } from '@/lib/class-names'

const outlineButtonClasses =
  'border border-border bg-background text-foreground shadow-xs hover:border-muted-foreground/35 hover:bg-accent hover:text-accent-foreground dark:border-input dark:bg-input/30 dark:hover:bg-input/50'

const mutedGhostButtonClasses =
  'text-muted-foreground hover:bg-accent hover:text-accent-foreground dark:hover:bg-accent/50'

const disabledOnAccentButtonClasses =
  'disabled:bg-accent disabled:text-muted-foreground disabled:opacity-100 disabled:hover:bg-accent disabled:hover:text-muted-foreground'

// A focus ring drawn inside the button, for controls at the edge of a clipped list or pane.
const insetFocusRingClasses =
  'focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring'

const insetGhostButtonClasses = `hover:bg-accent hover:text-accent-foreground dark:hover:bg-accent/50 transition-colors ${insetFocusRingClasses}`

const titlebarButtonClasses = `[-webkit-app-region:no-drag] hover:bg-accent hover:text-foreground ${insetFocusRingClasses}`

const chatToolButtonClasses =
  'text-chat-foreground-faint hover:bg-accent hover:text-chat-foreground aria-expanded:bg-accent aria-expanded:text-chat-foreground aria-pressed:bg-foreground/10 aria-pressed:text-primary aria-pressed:hover:text-primary dark:aria-pressed:bg-accent'

const buttonVariants = cva(
  "inline-flex shrink-0 items-center justify-center gap-2 rounded-md cursor-pointer text-sm font-medium whitespace-nowrap transition-[color,background-color,opacity] outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:pointer-events-none disabled:opacity-50 aria-disabled:opacity-50 aria-invalid:border-destructive aria-invalid:ring-destructive/20 dark:aria-invalid:ring-destructive/40 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
  {
    variants: {
      variant: {
        default: 'bg-primary text-primary-foreground hover:bg-primary/90',
        destructive:
          'bg-destructive text-white hover:bg-destructive/90 focus-visible:border-destructive focus-visible:ring-destructive/40 dark:bg-destructive/60 dark:focus-visible:ring-destructive/50',
        outline: outlineButtonClasses,
        'model-rail':
          'rounded-xl text-muted-foreground hover:bg-accent hover:text-accent-foreground aria-pressed:bg-secondary aria-pressed:text-secondary-foreground',
        'model-brand':
          'rounded-xl text-muted-foreground transition-[background-color,color,box-shadow] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] hover:bg-popover/70 hover:text-foreground aria-pressed:bg-popover aria-pressed:text-foreground aria-pressed:ring-1 aria-pressed:ring-border/60 aria-pressed:ring-inset motion-reduce:transition-none',
        'model-picker':
          'model-picker-reference rounded-lg text-chat-foreground-faint hover:text-chat-foreground-strong focus-visible:ring-0 focus-visible:underline focus-visible:underline-offset-4',
        'orchestration-tab': `${outlineButtonClasses} border-(--crew-border) bg-(--crew-surface) text-card-foreground shadow-floating dark:border-(--crew-border) dark:bg-(--crew-surface) dark:hover:bg-accent dark:hover:text-accent-foreground`,
        // An outline that must read as a control on a card: its border reaches 3:1 in both themes.
        'outline-strong': `${outlineButtonClasses} border-muted-foreground/75 hover:border-muted-foreground dark:border-muted-foreground/60 dark:hover:border-muted-foreground`,
        secondary: 'bg-secondary text-secondary-foreground hover:bg-secondary/80',
        // A notice's one solid call to action, filled with the theme's accent (its link colour, which
        // each theme sets) and the label derived for it; the built-in accent when no label reads on
        // the theme's. Hover moves 12% toward the neutral opposite of that label (see main.css), so
        // it darkens under a light label and lightens under a dark one.
        'theme-accent':
          'bg-theme-accent-fill text-theme-accent-foreground hover:bg-theme-accent-fill-hover',
        ghost: 'hover:bg-accent hover:text-accent-foreground dark:hover:bg-accent/50',
        // A quiet secondary action under a title, such as a toast's "Show list": muted until hovered.
        'ghost-muted': mutedGhostButtonClasses,
        'ghost-muted-disclosure': `${mutedGhostButtonClasses} aria-expanded:bg-accent aria-expanded:text-accent-foreground`,
        // A row action over its hovered row's accent fill, where ghost's accent hover would not show.
        'ghost-on-accent': `text-accent-foreground hover:bg-foreground/10 ${disabledOnAccentButtonClasses}`,
        // `ghost-on-accent` at a clipped list's edge, where an outset ring would lose a side.
        'ghost-on-accent-inset': `text-accent-foreground hover:bg-foreground/10 ${disabledOnAccentButtonClasses} ${insetFocusRingClasses}`,
        // `ghost-on-accent`'s outlined partner: outline's accent hover would not show on the accent fill.
        'outline-on-accent': `${outlineButtonClasses} hover:bg-foreground/5 ${disabledOnAccentButtonClasses} disabled:border-border disabled:shadow-none disabled:hover:border-border dark:disabled:border-border dark:disabled:bg-accent dark:disabled:hover:bg-accent`,
        disclosure:
          'text-xs focus-visible:ring-inset hover:bg-accent hover:text-accent-foreground dark:hover:bg-accent/50',
        'ghost-inset': insetGhostButtonClasses,
        'network-flag': `${insetGhostButtonClasses} text-muted-foreground opacity-0 group-hover/network:opacity-100 group-focus-within/network:opacity-100 aria-pressed:text-status-warning-text aria-pressed:opacity-100 motion-reduce:transition-none pointer-coarse:opacity-100`,
        titlebar: `${titlebarButtonClasses} text-muted-foreground`,
        'titlebar-navigation': `${titlebarButtonClasses} text-foreground disabled:text-muted-foreground`,
        // SVG opacity avoids brightening overlaps between icon strokes; the current page stays fully visible.
        'app-rail': `text-muted-foreground active:bg-worktree-sidebar-foreground/10 hover:bg-worktree-sidebar-foreground/6 data-[state=open]:bg-worktree-sidebar-foreground/10 data-[state=open]:text-foreground aria-[current=page]:bg-worktree-sidebar-foreground/10 aria-[current=page]:hover:bg-worktree-sidebar-foreground/10 aria-[current=page]:text-foreground motion-safe:[&>svg]:transition-opacity [&>svg]:opacity-70 hover:[&>svg]:opacity-100 data-[state=open]:[&>svg]:opacity-100 aria-[current=page]:[&>svg]:opacity-100 forced-colors:[&>svg]:opacity-100 ${insetFocusRingClasses}`,
        // Keep icon states visible on muted fields, which share accent's light-theme fill.
        'muted-field-icon':
          'text-muted-foreground hover:bg-foreground/[0.08] hover:text-foreground focus-visible:bg-foreground/[0.08] focus-visible:text-foreground aria-expanded:bg-foreground/[0.08] aria-expanded:text-foreground data-[state=open]:bg-foreground/[0.08] data-[state=open]:text-foreground',
        // The head queued card's Steer: ghost, filled as the primary while the composer previews Steer queued.
        'queued-head-steer':
          'hover:bg-accent hover:text-accent-foreground dark:hover:bg-accent/50 [[data-native-chat-root]:has([data-native-chat-steer-preview=steer-queued])_&]:bg-primary [[data-native-chat-root]:has([data-native-chat-steer-preview=steer-queued])_&]:text-primary-foreground',
        link: 'text-primary underline-offset-4 hover:underline',
        // A link in muted prose that must read as clickable at rest, such as a held ask's "send anyway":
        // foreground, always underlined, at the sentence's weight.
        'link-underlined':
          'font-normal text-foreground underline underline-offset-2 focus-visible:ring-2',
        // A quiet secondary link, such as a dialog footer's "Manual steps".
        'link-muted':
          'text-muted-foreground underline-offset-4 hover:text-foreground hover:underline',
        // A link-style action on an error line, e.g. "Delete anyway" under a failed row.
        'destructive-link': 'text-destructive underline-offset-4 hover:underline',
        'menu-launch':
          'min-w-0 flex-1 justify-start rounded-l-[7px] rounded-r-none text-foreground',
        'menu-segment': 'rounded-l-none border-l border-border',
        'pane-title': 'pane-title-split-trigger',
        'pane-title-close': 'pane-title-close',
        // A quiet row's Remove: text only until hover, so it does not compete with the row's actions.
        'ghost-destructive':
          'text-destructive hover:bg-destructive/10 hover:text-destructive dark:hover:bg-destructive/15',
        'ghost-warning':
          'text-status-warning-text hover:bg-status-warning-background hover:text-status-warning-text data-[state=open]:bg-status-warning-background data-[state=open]:text-status-warning-text',
        // A status that is also its fix, e.g. "Update in Slack": loud colour, link weight.
        'warning-link': 'text-status-warning-foreground underline-offset-4 hover:underline',
        // An inline action in a menu row, e.g. an account's Sign in: accent text, underlined while hovered or highlighted.
        'theme-accent-link': `text-theme-accent underline-offset-4 hover:underline focus:underline ${insetFocusRingClasses}`,
        // A chat notice's quiet icon tool: faint until hovered or open; pressed fills like a toggle.
        'chat-tool': chatToolButtonClasses,
        'chat-tool-inset': `${chatToolButtonClasses} ${insetFocusRingClasses}`,
        // Keep the primary chat action quiet when empty and tactile on press.
        'composer-send':
          'bg-primary text-primary-foreground shadow-xs transition-[background-color,color,transform,opacity] duration-150 hover:bg-primary/90 active:scale-95 disabled:bg-muted disabled:text-muted-foreground disabled:shadow-none disabled:opacity-100 disabled:hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring motion-reduce:transition-none motion-reduce:transform-none',
        // Stop keeps the primary circle so the running-state control stays the same size and weight as Send.
        'composer-stop':
          'bg-primary text-primary-foreground shadow-xs transition-[background-color,color,transform,opacity] duration-150 hover:bg-primary/90 active:scale-95 disabled:bg-primary disabled:text-primary-foreground disabled:shadow-none disabled:opacity-60 disabled:hover:bg-primary focus-visible:ring-2 focus-visible:ring-ring motion-reduce:transition-none motion-reduce:transform-none',
        // Translation off is an icon quiet at rest; on grows into a tinted pill with its language pair.
        'composer-translation':
          'text-chat-foreground-faint transition-[background-color,color,box-shadow,padding,border-radius] duration-150 hover:bg-accent hover:text-chat-foreground data-[active=true]:w-auto data-[active=true]:gap-1 data-[active=true]:rounded-full data-[active=true]:bg-chat-translation-surface data-[active=true]:px-2 data-[active=true]:text-chat-translation-foreground data-[active=true]:shadow-[inset_0_0_0_1px_var(--chat-translation-border)] data-[active=true]:hover:bg-chat-translation-surface data-[active=true]:hover:text-chat-translation-foreground focus-visible:ring-2 focus-visible:ring-ring',
        // The composer permission badge names the mode; only Full access carries a resting warning tint.
        'composer-permission':
          'text-chat-foreground-faint hover:bg-accent hover:text-chat-foreground data-[state=open]:bg-accent data-[state=open]:text-chat-foreground focus-visible:ring-2 focus-visible:ring-ring',
        'composer-permission-warning':
          'bg-status-warning-background text-status-warning-text hover:bg-status-warning-background hover:text-status-warning-text data-[state=open]:bg-status-warning-background data-[state=open]:text-status-warning-text focus-visible:ring-2 focus-visible:ring-ring',
        // A small red failure chip the user can open, e.g. a failed rebase.
        'destructive-chip':
          'border border-destructive/40 bg-destructive/10 text-destructive hover:bg-destructive/15 hover:text-destructive'
      },
      size: {
        default: 'h-9 px-4 py-2 has-[>svg]:px-3',
        xs: "h-6 gap-1 rounded-md px-2 text-xs has-[>svg]:px-1.5 [&_svg:not([class*='size-'])]:size-3",
        // `xs` at 13px with a 6px radius, for the one action in a 36px browser notice bar.
        'xs-notice': 'h-6 gap-1 rounded-sm px-2.5 text-[13px]',
        // `xs` trimmed to its text, for an action inside a 32px status line.
        'xs-compact':
          "h-5 gap-1 rounded-md px-1.5 py-0.5 text-xs [&_svg:not([class*='size-'])]:size-3",
        // A `link` inside a sentence: no box of its own, so it wraps with the text and lines up with its edge.
        inlineText:
          "h-auto gap-1 rounded-sm p-0 align-baseline text-xs [&_svg:not([class*='size-'])]:size-3",
        // `inlineText` at the surrounding sentence's own size and line height, for prose not set in text-xs.
        inlineInherit:
          "h-auto gap-1 rounded-sm p-0 align-baseline text-[length:inherit] leading-[inherit] [&_svg:not([class*='size-'])]:size-3",
        inline: 'h-6 gap-1 px-0 has-[>svg]:px-0',
        // A ghost name inside a row label: `inline`'s height, padded so its hover fill clears the text.
        inlineChip: 'h-6 gap-1 px-1.5',
        sm: 'h-8 gap-1.5 rounded-md px-3 has-[>svg]:px-2.5',
        toolbar: 'h-8 min-w-8 gap-1.5 px-2 text-xs has-[>svg]:px-2',
        'composer-picker':
          'h-6 min-w-6 gap-1 px-1.5 text-xs pointer-coarse:min-h-11 pointer-coarse:min-w-11',
        'composer-badge':
          'h-7.5 min-w-0 gap-1 rounded-lg px-1.5 text-xs font-medium pointer-coarse:min-h-11',
        'model-picker': 'h-9 min-w-0 max-w-full gap-0 px-1.5 text-xs pointer-coarse:min-h-11',
        'model-brand':
          'icon-control size-11 [--icon-control-target:2.75rem] [--icon-control-glyph:1rem]',
        'responsive-sm':
          'h-8 gap-1.5 rounded-md px-3 has-[>svg]:px-2.5 @max-xs:gap-1 @max-xs:px-1.5 @max-xs:text-xs @max-xs:has-[>svg]:px-1.5',
        pill: "h-7 gap-1.5 rounded-full px-3 text-xs [&_svg:not([class*='size-'])]:size-3",
        menu: 'h-8 gap-2 px-2 py-1.5 text-xs leading-5',
        // A launch-menu row's label segment, matching DropdownMenuItem's `launch` rows.
        'menu-launch': 'h-9 gap-2 px-2 text-[13px] leading-4',
        lg: 'h-10 rounded-md px-6 has-[>svg]:px-4',
        icon: 'icon-control size-10 [--icon-control-target:2.5rem] [--icon-control-glyph:1.25rem]',
        'icon-navigation':
          'icon-control size-11 [--icon-control-target:2.75rem] [--icon-control-glyph:1.5rem]',
        // The chat composer's compact toolbar controls: 30px at the default UI size, scaling with it.
        'icon-composer':
          'icon-control size-7.5 rounded-lg [--icon-control-target:1.875rem] [--icon-control-glyph:1rem]',
        'icon-xs': 'icon-control size-8 rounded-md',
        'model-search-clear': 'icon-control size-5 rounded-full [--icon-control-target:1.25rem]',
        // The dictation pill's round finish button.
        'icon-xs-round': 'icon-control size-8 rounded-full',
        'icon-sm':
          'icon-control size-9 [--icon-control-target:2.25rem] [--icon-control-glyph:1.125rem]',
        // The chat composer's round Send/Stop/Steer, and its compact form for one-line boxes.
        'icon-round':
          'icon-control size-7.5 rounded-full [--icon-control-target:1.875rem] [--icon-control-glyph:0.9375rem]',
        'icon-round-compact':
          'icon-control size-7.5 rounded-full [--icon-control-target:1.875rem] [--icon-control-glyph:0.9375rem]',
        'icon-lg':
          'icon-control size-11 [--icon-control-target:2.75rem] [--icon-control-glyph:1.25rem]',
        chip: "h-4 gap-0.5 rounded px-0.5 text-[10px] leading-none has-[>svg]:px-0.5 [&_svg:not([class*='size-'])]:size-2.5"
      }
    },
    defaultVariants: {
      variant: 'default',
      size: 'default'
    }
  }
)

const Button = React.forwardRef<
  HTMLButtonElement,
  React.ComponentProps<'button'> &
    VariantProps<typeof buttonVariants> & {
      asChild?: boolean
    }
>(function Button(
  { className, variant = 'default', size = 'default', asChild = false, ...props },
  ref
) {
  const Comp = asChild ? Slot.Root : 'button'

  return (
    <Comp
      ref={ref}
      data-slot="button"
      data-variant={variant}
      data-size={size}
      className={cn(buttonVariants({ variant, size, className }))}
      {...props}
    />
  )
})

export { Button, buttonVariants }
