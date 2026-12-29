/** The 24 Circle Loaders by Domi Kissi (https://circleloaders.dominikakissi.com/), in play order. */
export const CLAUDE_CIRCLE_LOADER_IDS = [
  'latitude',
  'meridian',
  'cascade',
  'venetian',
  'gyroscope',
  'scanline',
  'radar',
  'orbit',
  'constellation',
  'aperture',
  'iris',
  'gooey',
  'volute',
  'tunnel',
  'escapement',
  'tide',
  'corona',
  'lissajous',
  'halftone',
  'waveform',
  'rotor',
  'moire',
  'cardioid',
  'helix'
] as const

export type ClaudeCircleLoaderId = (typeof CLAUDE_CIRCLE_LOADER_IDS)[number]
