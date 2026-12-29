import type { NativeChatActivityOrbLook } from './native-chat-activity-phase'

/** The 24 Circle Loaders by Domi Kissi (https://circleloaders.dominikakissi.com/), by what Claude
 *  is doing. Activities that run long hold several figures and move between them. */
export const CLAUDE_CIRCLE_LOADERS_BY_ACTIVITY = {
  think: ['latitude', 'lissajous', 'cardioid'],
  reply: ['rotor', 'waveform'],
  read: ['scanline'],
  search: ['radar'],
  list: ['halftone'],
  edit: ['venetian'],
  write: ['tide'],
  test: ['corona'],
  check: ['moire'],
  build: ['gooey'],
  install: ['cascade'],
  run: ['gyroscope'],
  versionControl: ['helix'],
  web: ['meridian'],
  view: ['aperture'],
  delegate: ['constellation'],
  service: ['orbit'],
  wait: ['escapement'],
  compact: ['iris'],
  retry: ['volute'],
  recover: ['tunnel']
} as const

export type ClaudeCircleLoaderActivity = keyof typeof CLAUDE_CIRCLE_LOADERS_BY_ACTIVITY
export type ClaudeCircleLoaderId =
  (typeof CLAUDE_CIRCLE_LOADERS_BY_ACTIVITY)[ClaudeCircleLoaderActivity][number]

export function claudeCircleLoaderActivity({
  phase,
  variant,
  action
}: NativeChatActivityOrbLook): ClaudeCircleLoaderActivity {
  if (action) {
    return action
  }
  switch (phase) {
    case 'reasoning':
      return 'think'
    case 'working':
      return variant === 'gyro' ? 'run' : 'reply'
    case 'searching':
      return variant === 'lighthouse' ? 'web' : 'read'
    case 'using':
      return 'view'
    case 'background':
      return 'delegate'
    case 'idle':
      return 'service'
    case 'waiting':
      return 'wait'
    case 'compacting':
      return 'compact'
    case 'retrying':
      return variant === 'surge' ? 'recover' : 'retry'
  }
}
