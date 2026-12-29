/*
 * Pure SVG geometry definitions for the 24 Claude Circle Loaders.
 * Adapted from Circle Loaders by Domi Kissi (https://circleloaders.dominikakissi.com/).
 * All class names are cl-prefixed; all internal SVG id/url(#)/href(#) references
 * are scoped per React mount by ClaudeCircleLoader via useId().
 */
import type { ClaudeCircleLoaderId } from './claude-circle-loaders'
import rawSpecs from './claude-circle-loaders-geometry.json'

export type CircleLoaderSvgTag =
  | 'circle'
  | 'clipPath'
  | 'defs'
  | 'ellipse'
  | 'feColorMatrix'
  | 'feGaussianBlur'
  | 'filter'
  | 'g'
  | 'line'
  | 'linearGradient'
  | 'mask'
  | 'path'
  | 'pattern'
  | 'radialGradient'
  | 'rect'
  | 'stop'
  | 'text'
  | 'textPath'

export type CircleLoaderNode = {
  readonly tag: CircleLoaderSvgTag
  readonly props?: Readonly<Record<string, string | Readonly<Record<string, string>>>>
  readonly text?: string
  readonly children?: readonly CircleLoaderNode[]
}

export type CircleLoaderSpec = {
  readonly rootClass: string
  readonly nodes: readonly CircleLoaderNode[]
}

export const CLAUDE_CIRCLE_LOADER_SPECS = rawSpecs as unknown as Readonly<
  Record<ClaudeCircleLoaderId, CircleLoaderSpec>
>
