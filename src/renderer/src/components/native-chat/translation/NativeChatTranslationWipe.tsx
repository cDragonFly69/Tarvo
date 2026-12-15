import { Component, createRef, type ReactNode } from 'react'
import { usePrefersReducedMotion } from '@/hooks/theme/usePrefersReducedMotion'
import './native-chat-translation-wipe.css'

const WIPE_DURATION_MS = 900
type Props = {
  translated: boolean
  messageId: string
  className: string
  thinkingStyle?: string
  children: ReactNode
}
type WipeProps = Props & { reducedMotion: boolean }
type Snapshot = { previous: HTMLElement; height: number } | null

// The old Markdown must be measured before React replaces its DOM, including highlighted code.
class WipeFrame extends Component<WipeProps, unknown, Snapshot> {
  private readonly content = createRef<HTMLDivElement>()
  private finish?: () => void

  getSnapshotBeforeUpdate(before: WipeProps): Snapshot {
    const { translated, messageId, reducedMotion } = this.props
    const content = this.content.current
    if (
      !content ||
      reducedMotion ||
      before.messageId !== messageId ||
      before.translated === translated
    ) {
      return null
    }
    const previous = content.cloneNode(true)
    if (!(previous instanceof HTMLElement)) {
      return null
    }
    previous.inert = true
    previous.setAttribute('aria-hidden', 'true')
    previous.dataset.nativeChatFindSkip = ''
    previous.querySelectorAll('[id]').forEach((node) => node.removeAttribute('id'))
    previous.querySelectorAll('iframe, video, audio').forEach((node) => node.remove())
    return { previous, height: content.offsetHeight }
  }

  componentDidUpdate(before: WipeProps, _state: unknown, snapshot: Snapshot): void {
    if (before.messageId !== this.props.messageId || this.props.reducedMotion || snapshot) {
      this.finish?.()
    }
    const content = this.content.current
    const frame = content?.parentElement
    if (!snapshot || !frame || !content) {
      return
    }
    const { previous, height } = snapshot
    const nextHeight = content.offsetHeight
    frame.style.setProperty('--wipe-height', `${Math.max(height, nextHeight, 1)}px`)
    frame.append(previous)
    frame.classList.add('native-chat-translation-wipe')
    const resize = frame.animate([{ height: `${height}px` }, { height: `${nextHeight}px` }], {
      duration: WIPE_DURATION_MS,
      easing: 'cubic-bezier(0.65, 0, 0.35, 1)'
    })
    // Two half-curves give the sweep a cubic ease-in and ease-out without a per-frame JS loop.
    const wipe = frame.animate(
      [
        { '--wipe-x': '-50px', easing: 'cubic-bezier(0.333333, 0, 0.666667, 0)' },
        { '--wipe-x': '50%', easing: 'cubic-bezier(0.333333, 1, 0.666667, 1)' },
        { '--wipe-x': 'calc(100% + 50px)' }
      ],
      WIPE_DURATION_MS
    )
    this.finish = () => {
      wipe.onfinish = null
      wipe.cancel()
      resize.cancel()
      previous.remove()
      frame.classList.remove('native-chat-translation-wipe')
      frame.style.removeProperty('--wipe-height')
      this.finish = undefined
    }
    wipe.onfinish = this.finish
  }

  componentWillUnmount(): void {
    this.finish?.()
  }

  render() {
    return (
      <div
        className={this.props.className}
        data-native-chat-thinking={this.props.thinkingStyle}
      >
        <div ref={this.content}>{this.props.children}</div>
      </div>
    )
  }
}

export function NativeChatTranslationWipe(props: Props) {
  return <WipeFrame {...props} reducedMotion={usePrefersReducedMotion()} />
}
