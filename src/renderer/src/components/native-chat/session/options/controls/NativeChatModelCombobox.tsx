import { useRef, useState, type ReactNode } from 'react'
import { CommandEmpty, CommandGroup, CommandItem } from '@/components/ui/command'
import { ModelPicker, ModelPickerItem } from '@/components/ui/model-picker'
import { nativeChatModelDescription } from './native-chat-model-description'
import { useTranslate } from '@/i18n/use-translate'
import type {
  SessionOptionsCliUpdate,
  SessionOptionSelectChoice
} from '../../../../../../../shared/native-chat/input/native-chat-session-options'
import { nativeChatSessionChoiceLabel } from '../../../../../../../shared/native-chat/input/session-options/native-chat-session-option-labels'
import { sayNativeChatSessionOptionTranslated as say } from './native-chat-session-option-labels-text'
import { NativeChatSessionOptionChoiceBody } from './NativeChatSessionOptionChoiceBody'
import { NativeChatSessionOptionWriteGroup } from './NativeChatSessionOptionWriteGroup'
import { NativeChatModelNeedsCliUpdateRow } from './NativeChatModelNeedsCliUpdateRow'
import { NativeChatModelIcon } from './NativeChatModelIcon'
import { NativeChatModelRouteSidebar } from './NativeChatModelRouteSidebar'
import { NativeChatModelCapabilities } from './NativeChatModelCapabilities'
import {
  modelBrandName,
  nativeChatModelBrand,
  type NativeChatModelBrand
} from './native-chat-model-brand'
import { isCcSwitchModelId } from '../../../../../../../shared/cc-switch/cc-switch-types'
import {
  formatHumanReadableModelId,
  sameDshModelId
} from '../../../../../../../shared/agent-session/options/dsh-model-id'

type NativeChatModelComboboxProps = {
  choices: readonly SessionOptionSelectChoice[]
  heading?: string
  sourceModels?: {
    heading: string
    choices: readonly SessionOptionSelectChoice[]
    empty: string
  }
  fillHeight?: boolean
  currentValue: string | undefined
  /** Choices stay listed and searchable, but cannot be picked. */
  readOnly: boolean
  readOnlyReason: string | null
  /** A write is in flight; the rows take no pick until it settles, and the search stays usable. */
  busy: boolean
  /** Selecting the current model opens its settings without changing the route. */
  onSelect: (value: string) => void
  /** The chat host's own CLI, too old for models on Tavro's list. */
  cliUpdate?: SessionOptionsCliUpdate
  allowCustomModel?: boolean
  density?: 'default' | 'menu'
  brandBrowser?: {
    sourceBrand?: NativeChatModelBrand
    initialBrand?: NativeChatModelBrand
    onBrowseSources?: () => void
    onBrowseBrand?: (brand: NativeChatModelBrand) => void
    onAddProvider?: () => void
    availableBrands?: ReadonlySet<NativeChatModelBrand>
    emptyState?: ReactNode
    actions?: ReactNode
    onRefresh?: () => void
    refreshing: boolean
    reasoning: ReadonlySet<string>
    showAllChoices?: boolean
    /** Appended rows that stay on their own brand tab even when showAllChoices is set. */
    brandScopedChoices?: readonly (SessionOptionSelectChoice & {
      brand?: NativeChatModelBrand
    })[]
  }
  footer?: ReactNode
}

// Why not cmdk's scorer: it matches scattered letters and reorders the host's list.
function modelChoiceFilter(value: string, search: string, keywords?: string[]): number {
  const haystack = [value, ...(keywords ?? [])].join(' ').toLowerCase()
  const terms = search.toLowerCase().split(/\s+/).filter(Boolean)
  return terms.every((term) => haystack.includes(term)) ? 1 : 0
}

export function NativeChatModelCombobox({
  choices,
  heading,
  sourceModels,
  fillHeight = false,
  currentValue,
  readOnly,
  readOnlyReason,
  busy,
  onSelect,
  cliUpdate,
  allowCustomModel = false,
  density = 'menu',
  brandBrowser,
  footer
}: NativeChatModelComboboxProps): React.JSX.Element {
  const t = useTranslate()
  const searchLabel = brandBrowser
    ? t('modelRoute.searchPlaceholder', 'Search models, providers, or capabilities…')
    : t('components.native-chat.composer.searchModels', 'Search models…')
  const search = useRef<HTMLInputElement>(null)
  const [query, setQuery] = useState('')
  const [browsedBrand, setBrowsedBrand] = useState<'all' | NativeChatModelBrand | undefined>(
    brandBrowser?.initialBrand
  )
  const [prevSourceBrand, setPrevSourceBrand] = useState(brandBrowser?.sourceBrand)
  if (brandBrowser?.sourceBrand !== prevSourceBrand) {
    setPrevSourceBrand(brandBrowser?.sourceBrand)
    if (brandBrowser?.sourceBrand) {
      setBrowsedBrand(brandBrowser.sourceBrand)
    }
  }
  const searching = Boolean(query.trim())
  const customModel = query.trim()
  const sourceChoices = sourceModels?.choices ?? []
  const catalog = new Map(choices.map((choice) => [choice.value, choice]))
  const brandScopedChoices = brandBrowser?.brandScopedChoices ?? []
  const brandScopedIds = new Set(brandScopedChoices.map((choice) => choice.value))
  const lockedBrand = new Map(
    brandScopedChoices.flatMap((choice) =>
      choice.brand ? [[choice.value, choice.brand] as const] : []
    )
  )
  const openedBrand = useRef(brandBrowser?.initialBrand)
  if (brandBrowser) {
    for (const choice of sourceChoices) {
      catalog.set(choice.value, {
        ...choice,
        description: choice.description ?? catalog.get(choice.value)?.description
      })
    }
    for (const choice of brandScopedChoices) {
      if (!catalog.has(choice.value)) {
        catalog.set(choice.value, choice)
      }
    }
  }
  const catalogRows = [...catalog.values()].filter(
    (choice) =>
      !brandScopedIds.has(choice.value) &&
      !brandScopedChoices.some((scoped) => sameDshModelId(scoped.value, choice.value))
  )
  const sourceIds = new Set(sourceChoices.map((choice) => choice.value))
  const brandOf = (value: string) => {
    const locked = lockedBrand.get(value)
    if (locked) {
      return locked
    }
    const known = nativeChatModelBrand(value, catalog.get(value)?.label)
    return known === 'other' && sourceIds.has(value) ? (brandBrowser?.sourceBrand ?? known) : known
  }
  const availableBrands = new Set(
    [...catalog.keys(), ...(cliUpdate?.models.map((model) => model.id) ?? [])].map(brandOf)
  )
  for (const brandLock of lockedBrand.values()) {
    availableBrands.add(brandLock)
  }
  const currentBrand = currentValue ? brandOf(currentValue) : undefined
  const brand =
    browsedBrand === 'all'
      ? 'all'
      : browsedBrand &&
          (availableBrands.has(browsedBrand) || brandBrowser?.availableBrands?.has(browsedBrand))
        ? browsedBrand
        : currentBrand && availableBrands.has(currentBrand)
          ? currentBrand
          : (availableBrands.values().next().value ?? brandBrowser?.sourceBrand ?? 'all')
  const matchesBrand = (value: string) =>
    !brandBrowser || brand === 'all' || searching || brandOf(value) === brand
  const viewingOpenedBrand =
    !brandBrowser ||
    browsedBrand === undefined ||
    browsedBrand === 'all' ||
    browsedBrand === openedBrand.current ||
    brand === openedBrand.current
  const matchesListedBrand = (value: string) =>
    (Boolean(brandBrowser?.showAllChoices) && viewingOpenedBrand) || matchesBrand(value)
  const sourceCurrent = sourceChoices.some((choice) => choice.value === currentValue)
  const canAddModel =
    allowCustomModel &&
    isCcSwitchModelId(customModel) &&
    ![...choices, ...sourceChoices].some(
      (choice) => choice.value === customModel || choice.label === customModel
    )
  const listed = [
    ...(brandBrowser ? catalogRows : choices).filter((choice) => matchesListedBrand(choice.value)),
    ...brandScopedChoices.filter((choice) => matchesBrand(choice.value))
  ]
  // A model the CLI already lists is pickable, whatever the list says it needs.
  const needsUpdate = cliUpdate
    ? cliUpdate.models.filter((model) => matchesListedBrand(model.id) && !catalog.has(model.id))
    : []
  const renderChoice = (choice: SessionOptionSelectChoice, fromSource = false) => {
    const label = formatHumanReadableModelId(nativeChatSessionChoiceLabel(choice, say))
    const displayModelId = formatHumanReadableModelId(choice.value)
    const current = sameDshModelId(choice.value, currentValue)
    const description = nativeChatModelDescription(choice.value, choice.description, t)
    return (
      <ModelPickerItem
        key={choice.value}
        value={fromSource ? `ccs:${choice.value}` : choice.value}
        keywords={[
          choice.value,
          displayModelId,
          label,
          description ?? '',
          modelBrandName(brandOf(choice.value), t)
        ]}
        disabled={busy || (readOnly && !current)}
        current={current}
        brandRow={Boolean(brandBrowser)}
        capabilities={
          brandBrowser && (
            <NativeChatModelCapabilities
              model={choice.value}
              listedFastMode={choice.listedFastMode}
              hasEffort={brandBrowser.reasoning.has(choice.value)}
            />
          )
        }
        onSelect={() => onSelect(choice.value)}
        icon={
          brandBrowser || searching ? (
            <NativeChatModelIcon model={choice.value} size={brandBrowser ? 16 : 14} />
          ) : undefined
        }
        label={label}
        description={description}
        modelId={displayModelId}
      />
    )
  }
  return (
    <ModelPicker
      rail={
        brandBrowser && (
          <NativeChatModelRouteSidebar
            footer={brandBrowser.actions}
            available={new Set([...availableBrands, ...(brandBrowser.availableBrands ?? [])])}
            brand={searching ? 'all' : brand}
            busy={busy}
            includeAll
            onAddProvider={brandBrowser.onAddProvider}
            onBrand={(next) => {
              setBrowsedBrand(next)
              if (next !== 'all') {
                brandBrowser.onBrowseBrand?.(next)
              }
              setQuery('')
            }}
            compact
          />
        )
      }
      footer={footer}
      searchRef={search}
      searchLabel={searchLabel}
      query={query}
      onQueryChange={setQuery}
      fillHeight={fillHeight}
      busy={busy}
      pageKey={brandBrowser ? (searching ? 'search' : brand) : undefined}
      filter={modelChoiceFilter}
      defaultValue={!brandBrowser && sourceCurrent ? `ccs:${currentValue}` : currentValue}
      notice={
        readOnly && readOnlyReason ? (
          <div className="px-3 py-1.5 text-xs text-muted-foreground">{readOnlyReason}</div>
        ) : null
      }
    >
      <CommandEmpty>
        {brandBrowser?.refreshing && !catalogRows.length ? (
          <span role="status">
            {t('modelRoute.loadingProviderModels', 'Fetching provider models…')}
          </span>
        ) : (
          t('components.native-chat.composer.noModelsMatch', 'No models match your search.')
        )}
      </CommandEmpty>
      <NativeChatSessionOptionWriteGroup
        busy={busy}
        className={fillHeight && !brandBrowser ? 'flex h-full min-h-0 flex-col' : undefined}
      >
        {listed.length > 0 || needsUpdate.length > 0 ? (
          <div
            data-model-section="official"
            data-model-picker-scroll={fillHeight && !brandBrowser ? '' : undefined}
            className={
              fillHeight && !brandBrowser
                ? 'min-h-0 flex-1 overflow-y-auto scrollbar-sleek [&:has(>[cmdk-group][hidden])]:hidden'
                : undefined
            }
          >
            <CommandGroup heading={brandBrowser ? undefined : heading}>
              {/* One keyed array, so a row moving between sections keeps its highlight. */}
              {[
                ...(cliUpdate
                  ? needsUpdate.map((model) => (
                      <NativeChatModelNeedsCliUpdateRow
                        key={`cli-update:${model.id}`}
                        model={model}
                        update={cliUpdate}
                      />
                    ))
                  : []),
                ...listed.map((choice) => renderChoice(choice))
              ]}
            </CommandGroup>
          </div>
        ) : null}
        {sourceModels && !brandBrowser ? (
          <div
            data-model-section="ccs"
            data-model-picker-scroll={fillHeight ? '' : undefined}
            className={
              fillHeight
                ? 'min-h-0 flex-1 overflow-y-auto border-t border-border scrollbar-sleek [&:has(>[cmdk-group][hidden])]:hidden'
                : 'border-t border-border'
            }
          >
            <CommandGroup
              heading={sourceModels.heading}
              forceMount={!searching && sourceChoices.length === 0}
            >
              {sourceChoices.map((choice) => renderChoice(choice, true))}
              {!searching && sourceChoices.length === 0 ? (
                <p className="px-2 py-3 text-xs text-muted-foreground">{sourceModels.empty}</p>
              ) : null}
            </CommandGroup>
          </div>
        ) : null}
        {canAddModel ? (
          <CommandGroup className="shrink-0">
            <CommandItem
              value={customModel}
              selection="palette"
              className={density === 'default' ? 'min-h-11' : 'min-h-9'}
              disabled={busy || readOnly}
              onSelect={() => onSelect(customModel)}
            >
              <NativeChatModelIcon model={customModel} />
              <NativeChatSessionOptionChoiceBody
                label={t('modelRoute.useModelId', 'Use model ID: {{model}}', {
                  model: customModel
                })}
              />
            </CommandItem>
          </CommandGroup>
        ) : null}
      </NativeChatSessionOptionWriteGroup>
    </ModelPicker>
  )
}
