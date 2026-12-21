import {
  Children,
  cloneElement,
  isValidElement,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ComponentProps,
  type ReactNode
} from 'react'
import CommentMarkdown, {
  type CommentMarkdownExtension
} from '@/components/comment-markdown/CommentMarkdown'
import type { CommentMarkdownLinkClickHandler } from '@/components/comment-markdown/comment-markdown-element-renderers'
import { renderDocumentMarkdownLink } from '@/components/comment-markdown/comment-markdown-element-renderers'
import { cn } from '@/lib/class-names'
import { withoutPendingNativeChatVisualDirectiveTail } from '../../../../../shared/native-chat/visuals/native-chat-visual-directive'
import { NativeChatMarkdownCodeBlockContext } from './native-chat-markdown-code-block-context'
import { useNativeChatVisualMarkdownExtension } from '../media/visuals/native-chat-visual-markdown-extension'
import { useNativeChatFileLinkExists } from '../links/actions/use-native-chat-file-link-existence'
import { NativeChatMarkdownImageLinkContext } from '../media/images/NativeChatMarkdownImage'
import { NativeChatDeferredMarkdownImage } from '../media/images/NativeChatDeferredMarkdownImage'
import { remarkNativeChatFileDestinations } from './native-chat-markdown-file-destinations'
import { remarkNativeChatListItemNumbers } from './native-chat-markdown-list-item-numbers'
import { NativeChatLinkDestination } from '../links/previews/NativeChatLinkDestination'
import {
  createNativeChatMentionExtension,
  NativeChatMentionEveryoneContext,
  NativeChatMentionNamesContext,
  NativeChatSlackPeopleContext,
  withBoundBotMentions
} from '../native-chat-markdown-mentions'
import type { SlackPeople } from '../../../../../shared/connectors/slack-message-markup'
import { NativeChatLinkPeekContext } from '../links/previews/native-chat-link-peek-context'
import { useNativeChatLinkClick } from '../links/actions/native-chat-link-click-context'
import { useIsAntigravityNativeChat } from '../native-chat-agent-context'
import { AntigravityFileIcon } from '../antigravity/AntigravityFileIcon'
import { FileLanguageIcon } from '@/components/icons/FileLanguageIcon'
import { routeNativeChatHref } from '../../../../../shared/native-chat/file-access/native-chat-href-routing'
import './native-chat-markdown.css'

function inlineFileChipPath(pathText: string): string | null {
  const clean = (pathText.split(/[?#]/)[0] ?? pathText).replace(/:\d+(?:-\d+)?(?::\d+)?$/, '')
  // Only show file-type icon chips for paths that carry a file extension.
  return /\.[a-zA-Z0-9]{1,8}$/.test(clean) ? clean : null
}

/** Existing words stay opaque when a reply first starts growing. */
function useWordFadeArmed(fading: boolean): boolean {
  const [armed, setArmed] = useState(false)
  useEffect(() => {
    if (!fading) {
      setArmed(false)
      return
    }
    const frame = requestAnimationFrame(() => setArmed(true))
    return () => cancelAnimationFrame(frame)
  }, [fading])
  return armed && fading
}

type NativeChatMarkdownProps = Omit<
  ComponentProps<typeof CommentMarkdown>,
  'fileLinkExists' | 'onLinkClick' | 'allowFileUriLinks' | 'singleTildeStrikethrough'
> & {
  /** Link existing workspace paths when the chat can open them. */
  linkifyFilePaths?: boolean
  visualMessageId?: string
  /** The text is still arriving: it renders block by block, so an append re-parses only its tail. */
  streaming?: boolean
  /** The transcript row's identity, so reader choices inside the text outlive the row's mount. */
  rowKey?: string
  /** The content is a Slack message's drawn form: its mention links draw as mentions. */
  slackMentions?: boolean
  /** False keeps the fade's word elements (a held selection's) but animates nothing. */
  fadeAnimates?: boolean
}

const NO_NAMES: readonly string[] = []

/** Every chat surface rewrites `file:` destinations before sanitize can drop them. */
function withFileDestinations(
  visualExtension: CommentMarkdownExtension | undefined,
  mentionNames: readonly string[] | null,
  everyone = true,
  slackMentions = false,
  slackPeople: SlackPeople | null = null
): CommentMarkdownExtension {
  const names = mentionNames ?? (slackMentions || slackPeople ? NO_NAMES : null)
  const mentions = names
    ? createNativeChatMentionExtension(
        names,
        everyone && names.length > 0,
        slackMentions,
        slackPeople
      )
    : null
  return {
    remarkPlugins: [
      ...(visualExtension?.remarkPlugins ?? []),
      remarkNativeChatFileDestinations,
      ...(mentions?.remarkPlugins ?? [])
    ],
    extraFlowSyntaxMarkers: visualExtension?.remarkPlugins.length
      ? visualExtension.extraFlowSyntaxMarkers
      : [],
    sanitizeAttributes: {
      ...visualExtension?.sanitizeAttributes,
      ...mentions?.sanitizeAttributes
    },
    components: { ...visualExtension?.components, ...mentions?.components }
  }
}

type MarkdownElementProps = { node?: { tagName: string }; children?: ReactNode }

function containsImage(children: ReactNode): boolean {
  return Children.toArray(children).some(
    (child) =>
      isValidElement<MarkdownElementProps>(child) &&
      (child.props.node?.tagName === 'img' || containsImage(child.props.children))
  )
}

// T3 Code `.chat-markdown` blocks: 10px between blocks (0.65rem at 14px prose) and 3px between items.
const NATIVE_CHAT_TEXT_BLOCK_COMPONENTS: CommentMarkdownExtension['components'] = {
  p: ({ children }) => <p className="my-2.5 first:mt-0 last:mb-0">{children}</p>,
  ul: ({ children }) => <ul className="my-2.5 ml-5 list-disc space-y-0.75">{children}</ul>,
  ol: ({ children, start }) => (
    <ol start={start} className="my-2.5 ml-5 list-decimal space-y-0.75">
      {children}
    </ol>
  ),
  li: ({ children, value }) => (
    <li value={value} className="[&>input]:pointer-events-none">
      {children}
    </li>
  )
}

function createNativeChatImageExtension(
  visualExtension: CommentMarkdownExtension | undefined,
  onLinkClick: CommentMarkdownLinkClickHandler | undefined,
  mentionNames: readonly string[] | null,
  everyone: boolean,
  slackMentions: boolean,
  slackPeople: SlackPeople | null,
  isAntigravity = false
): CommentMarkdownExtension {
  const base = withFileDestinations(
    visualExtension,
    mentionNames,
    everyone,
    slackMentions,
    slackPeople
  )
  return {
    ...base,
    remarkPlugins: [...base.remarkPlugins, remarkNativeChatListItemNumbers],
    sanitizeAttributes: { ...base.sanitizeAttributes, li: ['value'] },
    components: {
      ...NATIVE_CHAT_TEXT_BLOCK_COMPONENTS,
      ...base.components,
      img: ({ src, alt }) => <NativeChatDeferredMarkdownImage src={src} alt={alt} />,
      a: (props) => {
        const route = routeNativeChatHref(props.href)
        const fileChipPath = route.kind === 'file' ? inlineFileChipPath(route.pathText) : null
        const renderAnchor = (children: ReactNode): ReactNode =>
          renderDocumentMarkdownLink(
            props.href,
            fileChipPath ? (
              isAntigravity ? (
                <span data-antigravity-file-pill="true">
                  <AntigravityFileIcon filePath={fileChipPath} className="size-3.5" />
                  <span>{children}</span>
                </span>
              ) : (
                <span data-native-chat-file-chip="true">
                  <FileLanguageIcon filePath={fileChipPath} className="size-[1em]" />
                  {'\u2060'}
                  <span data-native-chat-file-chip-label="true">{children}</span>
                </span>
              )
            ) : (
              children
            ),
            onLinkClick,
            (anchor, href) => (
              <NativeChatLinkDestination href={href}>
                {route.kind === 'file'
                  ? cloneElement(anchor, { 'data-native-chat-file-link': true })
                  : anchor}
              </NativeChatLinkDestination>
            )
          )
        const renderChild = (child: ReactNode): ReactNode => {
          if (!isValidElement<MarkdownElementProps>(child) || !containsImage(child)) {
            return renderAnchor(child)
          }
          if (child.props.node?.tagName === 'img') {
            return (
              <NativeChatMarkdownImageLinkContext.Provider value={props.href}>
                <span data-native-chat-link-href={props.href}>{child}</span>
              </NativeChatMarkdownImageLinkContext.Provider>
            )
          }
          return cloneElement(child, {}, Children.map(child.props.children, renderChild))
        }
        return containsImage(props.children)
          ? Children.map(props.children, renderChild)
          : renderAnchor(props.children)
      }
    }
  }
}

export function NativeChatMarkdown({
  className,
  linkifyFilePaths = false,
  fadeFrom,
  visualMessageId,
  streaming = false,
  growing = false,
  rowKey,
  content,
  variant,
  slackMentions = false,
  fadeAnimates = true,
  ...props
}: NativeChatMarkdownProps): React.JSX.Element {
  const onLinkClick = useNativeChatLinkClick()
  const isAntigravity = useIsAntigravityNativeChat()
  const wordFadeArmed = useWordFadeArmed(fadeFrom !== undefined && fadeAnimates)
  const visualExtension = useNativeChatVisualMarkdownExtension(visualMessageId)
  const mentionNames = withBoundBotMentions(useContext(NativeChatMentionNamesContext), content)
  const everyone = useContext(NativeChatMentionEveryoneContext)
  // A Slack message's drawn form has its tokens drawn already.
  const chatSlackPeople = useContext(NativeChatSlackPeopleContext)
  const slackPeople = slackMentions ? null : chatSlackPeople
  const extension = useMemo(
    () =>
      variant === 'document'
        ? createNativeChatImageExtension(
            visualExtension,
            onLinkClick,
            mentionNames,
            everyone,
            slackMentions,
            slackPeople,
            isAntigravity
          )
        : withFileDestinations(visualExtension, mentionNames, everyone, slackMentions, slackPeople),
    [
      everyone,
      isAntigravity,
      mentionNames,
      onLinkClick,
      slackMentions,
      slackPeople,
      variant,
      visualExtension
    ]
  )
  const fileLinkExists = useNativeChatFileLinkExists(
    linkifyFilePaths && onLinkClick !== undefined,
    streaming
  )
  const { githubRepo } = useContext(NativeChatLinkPeekContext)
  const contentGrowing = growing || streaming
  const codeBlockContext = useMemo(
    () => ({ rowKey, growing: contentGrowing }),
    [rowKey, contentGrowing]
  )
  return (
    <NativeChatMarkdownCodeBlockContext.Provider value={codeBlockContext}>
      <CommentMarkdown
        {...props}
        variant={variant}
        growing={contentGrowing}
        // Only full chat messages expand bare #123 references to repository links.
        githubRepo={variant === 'document' ? githubRepo?.referenceRepo : undefined}
        onLinkClick={onLinkClick}
        allowFileUriLinks={onLinkClick !== undefined}
        content={
          visualExtension && streaming
            ? withoutPendingNativeChatVisualDirectiveTail(content)
            : content
        }
        math
        extension={extension}
        fileLinkExists={fileLinkExists}
        fadeFrom={fadeFrom}
        renderMermaid={!streaming}
        keepMermaidSourceWhilePending
        unknownHtmlAsText
        singleTildeStrikethrough={false}
        data-word-fade={wordFadeArmed ? '' : undefined}
        data-block-fade={wordFadeArmed && streaming ? '' : undefined}
        className={cn('native-chat-markdown', className)}
      />
    </NativeChatMarkdownCodeBlockContext.Provider>
  )
}
