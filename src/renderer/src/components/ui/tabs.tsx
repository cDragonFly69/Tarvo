'use client'

import * as React from 'react'
import { cva, type VariantProps } from 'class-variance-authority'
import * as TabsPrimitive from 'radix-ui/tabs'

import { cn } from '@/lib/class-names'

function Tabs({
  className,
  orientation = 'horizontal',
  spacing = 'default',
  ...props
}: React.ComponentProps<typeof TabsPrimitive.Root> & { spacing?: 'default' | 'relaxed' | 'none' }) {
  return (
    <TabsPrimitive.Root
      data-slot="tabs"
      data-orientation={orientation}
      orientation={orientation}
      className={cn(
        'group/tabs flex data-[orientation=horizontal]:flex-col',
        spacing === 'none' ? 'gap-0' : spacing === 'relaxed' ? 'gap-5' : 'gap-2',
        className
      )}
      {...props}
    />
  )
}

const tabsListVariants = cva(
  'group/tabs-list inline-flex w-fit items-center justify-center rounded-lg p-[3px] text-muted-foreground group-data-[orientation=vertical]/tabs:h-fit group-data-[orientation=vertical]/tabs:flex-col data-[variant=line]:rounded-none',
  {
    variants: {
      variant: {
        default: 'bg-muted',
        line: 'gap-1 bg-transparent',
        tiles: 'bg-transparent'
      },
      size: {
        default: 'group-data-[orientation=horizontal]/tabs:h-9',
        sm: 'group-data-[orientation=horizontal]/tabs:h-7',
        'compact-line':
          'group-data-[orientation=horizontal]/tabs:h-9 min-w-max justify-start gap-3 p-0',
        wrap: 'group-data-[orientation=horizontal]/tabs:h-auto w-full flex-wrap justify-start gap-2 p-0'
      }
    },
    defaultVariants: {
      variant: 'default',
      size: 'default'
    }
  }
)

function TabsList({
  className,
  variant = 'default',
  size = 'default',
  ...props
}: React.ComponentProps<typeof TabsPrimitive.List> & VariantProps<typeof tabsListVariants>) {
  return (
    <TabsPrimitive.List
      data-slot="tabs-list"
      data-variant={variant}
      data-size={size}
      className={cn(tabsListVariants({ variant, size }), className)}
      {...props}
    />
  )
}

function TabsTrigger({ className, ...props }: React.ComponentProps<typeof TabsPrimitive.Trigger>) {
  return (
    <TabsPrimitive.Trigger
      data-slot="tabs-trigger"
      className={cn(
        "relative inline-flex h-[calc(100%-1px)] flex-1 items-center justify-center gap-1.5 rounded-md border border-transparent px-2 py-1 text-sm font-medium whitespace-nowrap text-foreground/60 transition-all group-data-[orientation=vertical]/tabs:w-full group-data-[orientation=vertical]/tabs:justify-start hover:text-foreground focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-1 focus-visible:outline-ring disabled:pointer-events-none disabled:opacity-50 group-data-[variant=default]/tabs-list:data-[state=active]:shadow-sm group-data-[variant=line]/tabs-list:data-[state=active]:shadow-none dark:text-muted-foreground dark:hover:text-foreground [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
        'group-data-[variant=line]/tabs-list:bg-transparent group-data-[variant=line]/tabs-list:data-[state=active]:bg-transparent dark:group-data-[variant=line]/tabs-list:data-[state=active]:border-transparent dark:group-data-[variant=line]/tabs-list:data-[state=active]:bg-transparent',
        'group-data-[size=sm]/tabs-list:gap-1 group-data-[size=sm]/tabs-list:text-xs',
        'group-data-[size=compact-line]/tabs-list:flex-none group-data-[size=compact-line]/tabs-list:px-1 group-data-[size=compact-line]/tabs-list:text-xs group-data-[size=compact-line]/tabs-list:after:bottom-0 group-data-[size=compact-line]/tabs-list:motion-reduce:transition-none',
        'group-data-[variant=tiles]/tabs-list:h-11 group-data-[variant=tiles]/tabs-list:flex-none group-data-[variant=tiles]/tabs-list:gap-2 group-data-[variant=tiles]/tabs-list:border-border group-data-[variant=tiles]/tabs-list:px-3 group-data-[variant=tiles]/tabs-list:after:hidden group-data-[variant=tiles]/tabs-list:data-[state=active]:border-foreground/40 group-data-[variant=tiles]/tabs-list:data-[state=active]:bg-accent dark:group-data-[variant=tiles]/tabs-list:data-[state=active]:border-foreground/40 dark:group-data-[variant=tiles]/tabs-list:data-[state=active]:bg-accent',
        'data-[state=active]:bg-background data-[state=active]:text-foreground dark:data-[state=active]:border-input dark:data-[state=active]:bg-input/30 dark:data-[state=active]:text-foreground',
        'after:absolute after:bg-foreground after:opacity-0 after:transition-opacity group-data-[orientation=horizontal]/tabs:after:inset-x-0 group-data-[orientation=horizontal]/tabs:after:bottom-[-5px] group-data-[orientation=horizontal]/tabs:after:h-0.5 group-data-[orientation=vertical]/tabs:after:inset-y-0 group-data-[orientation=vertical]/tabs:after:-right-1 group-data-[orientation=vertical]/tabs:after:w-0.5 group-data-[variant=line]/tabs-list:data-[state=active]:after:opacity-100',
        className
      )}
      {...props}
    />
  )
}

function TabsContent({ className, ...props }: React.ComponentProps<typeof TabsPrimitive.Content>) {
  return (
    <TabsPrimitive.Content
      data-slot="tabs-content"
      className={cn('flex-1 outline-none', className)}
      {...props}
    />
  )
}

export { Tabs, TabsList, TabsTrigger, TabsContent, tabsListVariants }
