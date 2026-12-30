import { useMemo, type JSX } from 'react'
import {
  BarChart3,
  Bot,
  Globe,
  Languages,
  Layers,
  MessageSquare,
  PanelLeft,
  RefreshCw,
  Settings,
  Shield,
  Sparkles,
  Terminal
} from 'lucide-react'
import { openAppHttpLinkFromAnchor } from '@/lib/browser/navigation/app-http-link-open'
import { useIntlLocale, useTranslate } from '@/i18n/use-translate'
import { cn } from '@/lib/class-names'
import {
  groupReleaseItemsByArea,
  tokenizeInlineReleaseText,
  type ReleaseAreaId,
  type ReleaseCategory,
  type StructuredReleaseItem,
  type StructuredReleaseNotes
} from './release-notes-structured'

const CATEGORY_ORDER: readonly ReleaseCategory[] = ['added', 'improved', 'fixed']

function AreaGlyph({ areaId }: { areaId: ReleaseAreaId }): JSX.Element {
  const props = { size: 14, strokeWidth: 1.8, 'aria-hidden': true as const }
  switch (areaId) {
    case 'usage':
      return <BarChart3 {...props} />
    case 'sidebar':
      return <PanelLeft {...props} />
    case 'network':
      return <Globe {...props} />
    case 'proxy':
      return <Shield {...props} />
    case 'chat':
      return <MessageSquare {...props} />
    case 'agents':
      return <Bot {...props} />
    case 'settings':
      return <Settings {...props} />
    case 'terminal':
      return <Terminal {...props} />
    case 'updates':
      return <RefreshCw {...props} />
    case 'translation':
      return <Languages {...props} />
    case 'appearance':
      return <Sparkles {...props} />
    case 'workspace':
      return <Layers {...props} />
  }
}

function areaLabel(areaId: ReleaseAreaId, t: ReturnType<typeof useTranslate>): string {
  switch (areaId) {
    case 'usage':
      return t('updates.startupChangelog.area.usage', 'Usage')
    case 'sidebar':
      return t('updates.startupChangelog.area.sidebar', 'Sidebar')
    case 'network':
      return t('updates.startupChangelog.area.network', 'Network')
    case 'proxy':
      return t('updates.startupChangelog.area.proxy', 'Proxy')
    case 'chat':
      return t('updates.startupChangelog.area.chat', 'Chat')
    case 'agents':
      return t('updates.startupChangelog.area.agents', 'Agents')
    case 'settings':
      return t('updates.startupChangelog.area.settings', 'Settings')
    case 'terminal':
      return t('updates.startupChangelog.area.terminal', 'Terminal')
    case 'updates':
      return t('updates.startupChangelog.area.updates', 'Updates')
    case 'translation':
      return t('updates.startupChangelog.area.translation', 'Translation')
    case 'appearance':
      return t('updates.startupChangelog.area.appearance', 'Appearance')
    case 'workspace':
      return t('updates.startupChangelog.area.workspace', 'Workspace')
  }
}

function categoryHeading(category: ReleaseCategory, t: ReturnType<typeof useTranslate>): string {
  if (category === 'added') {
    return t('updates.startupChangelog.sectionAdded', 'New')
  }
  if (category === 'improved') {
    return t('updates.startupChangelog.sectionImproved', 'Improved')
  }
  return t('updates.startupChangelog.sectionFixed', 'Fixed')
}

function InlineRichText({ text }: { text: string }): JSX.Element {
  const tokens = useMemo(() => tokenizeInlineReleaseText(text), [text])
  return (
    <>
      {tokens.map((token) => {
        if (token.kind === 'code') {
          return <code key={token.key}>{token.text}</code>
        }
        if (token.kind === 'strong') {
          return <strong key={token.key}>{token.text}</strong>
        }
        if (token.kind === 'link') {
          return (
            <a
              key={token.key}
              href={token.url}
              target="_blank"
              rel="noopener noreferrer"
              onClick={openAppHttpLinkFromAnchor}
              className="tavro-rn-inline-link"
            >
              {token.text}
            </a>
          )
        }
        return <span key={token.key}>{token.text}</span>
      })}
    </>
  )
}

function ReleaseCategorySection({
  kind,
  items,
  isEnglish
}: {
  kind: ReleaseCategory
  items: readonly StructuredReleaseItem[]
  isEnglish: boolean
}): JSX.Element | null {
  const t = useTranslate()
  const grouped = useMemo(() => groupReleaseItemsByArea(items), [items])
  if (items.length === 0) {
    return null
  }
  return (
    <section className="tavro-rn-sec" data-kind={kind} data-changelog-group={kind}>
      <h3 className="tavro-rn-sec-h">
        <i className="tavro-rn-sec-dot" aria-hidden="true" />
        <span>{categoryHeading(kind, t)}</span>
        <small>{items.length}</small>
      </h3>
      <ul className={cn('tavro-rn-rows', isEnglish && 'tavro-rn-rows--en')}>
        {grouped.map((group) => {
          const label = areaLabel(group.areaId, t)
          return (
            <li key={group.key} data-multi={group.items.length > 1 ? 'true' : undefined}>
              <span className="tavro-rn-area" title={label}>
                <AreaGlyph areaId={group.areaId} />
                <span>{label}</span>
              </span>
              <div className="tavro-rn-rows-list">
                {group.items.map((item) => (
                  <div key={item.id} className="tavro-rn-item" data-changelog-entry="">
                    {item.lead ? (
                      <b>
                        <InlineRichText text={item.lead} />
                      </b>
                    ) : null}
                    <span>
                      <InlineRichText text={item.body} />
                    </span>
                  </div>
                ))}
              </div>
            </li>
          )
        })}
      </ul>
    </section>
  )
}

export function ReleaseNotesSectionList({
  release
}: {
  release: StructuredReleaseNotes
}): JSX.Element {
  const t = useTranslate()
  const locale = useIntlLocale()
  const isEnglish = !locale.toLowerCase().startsWith('zh')

  return (
    <div data-changelog-batch={release.id} data-changelog-source={release.source}>
      {release.highlight ? (
        <div className="tavro-rn-hl" data-release-notes-highlight="">
          <p className="tavro-rn-hl-kicker">
            {release.source === 'remote'
              ? t('updates.startupChangelog.remoteBadge', 'Latest release')
              : t('updates.startupChangelog.highlightBadge', 'Highlight')}
          </p>
          <h3 className="tavro-rn-hl-title">{release.highlight.title}</h3>
          <p className="tavro-rn-hl-line">
            <InlineRichText text={release.highlight.line} />
          </p>
        </div>
      ) : null}

      {CATEGORY_ORDER.map((kind) => {
        const items =
          kind === 'added' ? release.added : kind === 'improved' ? release.improved : release.fixed
        return <ReleaseCategorySection key={kind} kind={kind} items={items} isEnglish={isEnglish} />
      })}
    </div>
  )
}
