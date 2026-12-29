import { createElement, useId, type CSSProperties, type ReactNode } from 'react'
import { cn } from '@/lib/class-names'
import { observeOffscreenAnimation } from '@/lib/window-activity/offscreen-animation-pause'
import './claude-circle-loaders.css'
import { resolveClaudeCircleLoaderId, type ClaudeCircleLoaderId } from './claude-circle-loaders'
import { CLAUDE_CIRCLE_LOADER_SPECS, type CircleLoaderNode } from './claude-circle-loaders-geometry'
import type {
  NativeChatActivityActionHint,
  NativeChatActivityPhase
} from './native-chat-activity-phase'
import type { ThinkingOrbVariant } from './thinking-orbs-engine'

export type ClaudeCircleLoaderProps = {
  loader?: ClaudeCircleLoaderId
  phase?: NativeChatActivityPhase
  variant?: ThinkingOrbVariant
  actionHint?: NativeChatActivityActionHint
  size?: number
  paused?: boolean
  className?: string
}

const URL_REF_RE = /url\(#([^)]+)\)/g

function scopeSvgProps(
  props: CircleLoaderNode['props'],
  uid: string,
  key: string
): Record<string, unknown> {
  const out: Record<string, unknown> = { key }
  if (!props) {
    return out
  }
  for (const [name, value] of Object.entries(props)) {
    if (typeof value !== 'string') {
      out[name] = value as CSSProperties
      continue
    }
    if (name === 'id') {
      out[name] = `${uid}-${value}`
    } else if (name === 'href' && value.startsWith('#')) {
      out[name] = `#${uid}-${value.slice(1)}`
    } else if (value.includes('url(#')) {
      out[name] = value.replace(URL_REF_RE, (_, ref: string) => `url(#${uid}-${ref})`)
    } else {
      out[name] = value
    }
  }
  return out
}

function renderCircleLoaderNode(node: CircleLoaderNode, uid: string, key: string): ReactNode {
  const props = scopeSvgProps(node.props, uid, key)
  if (node.children && node.children.length > 0) {
    return createElement(
      node.tag,
      props,
      ...node.children.map((child, idx) => renderCircleLoaderNode(child, uid, `${key}.${idx}`))
    )
  }
  if (node.text !== undefined) {
    return createElement(node.tag, props, node.text)
  }
  return createElement(node.tag, props)
}

export function ClaudeCircleLoader({
  loader,
  phase = 'reasoning',
  variant,
  actionHint,
  size = 20,
  paused = false,
  className
}: ClaudeCircleLoaderProps): React.JSX.Element {
  const rawId = useId()
  const uid = `cl-${rawId.replace(/[^a-zA-Z0-9_-]/g, '')}`
  const loaderId = loader ?? resolveClaudeCircleLoaderId(phase, variant, actionHint)
  const spec = CLAUDE_CIRCLE_LOADER_SPECS[loaderId]

  return (
    <svg
      ref={observeOffscreenAnimation}
      aria-hidden="true"
      viewBox="0 0 64 64"
      fill="none"
      width={size}
      height={size}
      className={cn(spec.rootClass, 'shrink-0', className)}
      data-claude-circle-loader={loaderId}
      data-claude-loader-phase={phase}
      data-claude-loader-variant={variant ?? 'default'}
      data-claude-loader-size={size <= 24 ? 'compact' : 'detail'}
      data-paused={paused ? 'true' : undefined}
    >
      {spec.nodes.map((node, index) => renderCircleLoaderNode(node, uid, String(index)))}
    </svg>
  )
}
