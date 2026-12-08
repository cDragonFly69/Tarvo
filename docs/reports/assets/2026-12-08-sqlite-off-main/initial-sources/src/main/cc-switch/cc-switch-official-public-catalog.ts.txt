import type { CcSwitchModel, CcSwitchCatalogError } from '../../shared/cc-switch/cc-switch-types'
import { readFetchResponseTextWithinLimit } from '../../shared/network/fetch-response-body'
import type { MainHttpClient } from '../network/http-client'
import { parseCcSwitchCodexModels } from './cc-switch-codex-models'
import { officialBrandCatalogSource } from './cc-switch-brand-catalogs'

const CODEX_CATALOG_URL =
  'https://api.github.com/repos/openai/codex/contents/codex-rs/models-manager/models.json'
const CLAUDE_MODELS_URL =
  'https://api.github.com/repos/anthropics/anthropic-sdk-typescript/contents/src/resources/messages/messages.ts'
const CLAUDE_DEPRECATED_MODELS_URL =
  'https://api.github.com/repos/anthropics/anthropic-sdk-typescript/contents/src/internal/data/deprecated-models.ts'
const MAX_CATALOG_BYTES = 2 * 1024 * 1024
const REQUEST_TIMEOUT_MS = 15_000

export type OfficialCatalogDocument = {
  url: string
  body: string
  etag?: string
  lastModified?: string
}

export type OfficialCatalogRevision = {
  models: CcSwitchModel[]
  documents: OfficialCatalogDocument[]
}

export class OfficialCatalogError extends Error {
  constructor(
    readonly code: CcSwitchCatalogError,
    message: string,
    options?: ErrorOptions
  ) {
    super(message, options)
  }
}

type PublicCatalogSource = {
  url: string
  additionalUrls?: readonly string[]
  parse: (body: string, additionalBodies: readonly string[]) => CcSwitchModel[]
}

function declaredClaudeModels(source: string): string[] {
  const declaration = /export\s+type\s+Model\s*=([\s\S]*?);/.exec(source)?.[1]
  if (!declaration) {
    throw new Error('The official Anthropic SDK model declaration was not found.')
  }
  const withoutComments = declaration.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\r\n]*/g, '')
  const models: string[] = []
  for (const member of withoutComments.split('|')) {
    const value = member.trim()
    if (!value || /^\(\s*string\s*&\s*\{\s*\}\s*\)$/.test(value)) {
      continue
    }
    const id = /^['"](claude-[a-z0-9-]{1,128})['"]$/.exec(value)?.[1]
    if (!id) {
      throw new Error('The official Anthropic SDK model declaration has an unsupported format.')
    }
    models.push(id)
  }
  if (models.length === 0 || models.length > 256) {
    throw new Error('The official Anthropic SDK returned an invalid model count.')
  }
  return models
}

export function parseOfficialClaudeSdkModels(
  source: string,
  deprecations: string
): CcSwitchModel[] {
  const deprecatedDeclaration =
    /export\s+const\s+DEPRECATED_MODELS\b[^=]*=\s*\{([\s\S]*?)\}\s*(?:as\s+const\s*)?;/.exec(
      deprecations
    )?.[1]
  if (deprecatedDeclaration === undefined) {
    throw new Error('The official Anthropic SDK deprecated-model list was not found.')
  }
  const deprecated = new Set(
    [...deprecatedDeclaration.matchAll(/['"](claude-[a-z0-9-]{1,128})['"]\s*:/g)].map(
      (match) => match[1]!
    )
  )
  return [...new Set(declaredClaudeModels(source))]
    .filter((id) => !deprecated.has(id))
    .map((id) => ({ id, label: id, reasoningLevels: [] }))
}

export function publicCatalogSource(brand: string): PublicCatalogSource | undefined {
  if (brand === 'openai') {
    return {
      url: CODEX_CATALOG_URL,
      parse: (body) => parseCcSwitchCodexModels(JSON.parse(body))
    }
  }
  if (brand === 'anthropic') {
    return {
      url: CLAUDE_MODELS_URL,
      additionalUrls: [CLAUDE_DEPRECATED_MODELS_URL],
      parse: (body, additional) => parseOfficialClaudeSdkModels(body, additional[0]!)
    }
  }
  return officialBrandCatalogSource(brand)
}

async function readPublicCatalogBody(
  url: string,
  send: MainHttpClient['fetch'],
  signal: AbortSignal,
  previous?: OfficialCatalogDocument
): Promise<OfficialCatalogDocument> {
  let response: Response
  try {
    response = await send(url, {
      headers: {
        Accept:
          new URL(url).hostname === 'api.github.com'
            ? 'application/vnd.github.raw+json'
            : 'text/markdown, text/plain, application/json, text/html',
        ...(previous?.etag
          ? { 'If-None-Match': previous.etag }
          : previous?.lastModified
            ? { 'If-Modified-Since': previous.lastModified }
            : {})
      },
      signal,
      redirect: 'error',
      credentials: 'omit',
      cache: 'no-store'
    })
  } catch (cause) {
    throw new OfficialCatalogError(
      'network',
      'Could not reach the official public model catalog. Check the connection and retry.',
      { cause }
    )
  }
  if (response.status === 304 && previous) {
    await response.body?.cancel()
    return previous
  }
  if (!response.ok) {
    await response.body?.cancel()
    throw new OfficialCatalogError(
      'network',
      `The official public model catalog returned HTTP ${response.status}.`
    )
  }
  return {
    url,
    body: await readFetchResponseTextWithinLimit(response, MAX_CATALOG_BYTES),
    ...(response.headers.get('etag') ? { etag: response.headers.get('etag')! } : {}),
    ...(response.headers.get('last-modified')
      ? { lastModified: response.headers.get('last-modified')! }
      : {})
  }
}

export async function fetchOfficialPublicModelCatalog(
  brand: string,
  send: MainHttpClient['fetch']
): Promise<CcSwitchModel[]> {
  return (await fetchOfficialCatalogRevision(brand, send)).models
}

export async function fetchOfficialCatalogRevision(
  brand: string,
  send: MainHttpClient['fetch'],
  previous?: OfficialCatalogRevision,
  now = Date.now()
): Promise<OfficialCatalogRevision> {
  const source = publicCatalogSource(brand)
  if (!source) {
    throw new OfficialCatalogError(
      'unavailable',
      'An official public model catalog is not available for this brand.'
    )
  }
  const signal = AbortSignal.timeout(REQUEST_TIMEOUT_MS)
  const documents = await Promise.all(
    [source.url, ...(source.additionalUrls ?? [])].map((url) =>
      readPublicCatalogBody(
        url,
        send,
        signal,
        previous?.documents.find((item) => item.url === url)
      )
    )
  )
  if (
    previous?.models.length &&
    documents.every(
      (document, index) =>
        document.url === previous.documents[index]?.url &&
        document.body === previous.documents[index]?.body
    ) &&
    documents.length === previous.documents.length
  ) {
    return { models: previous.models, documents }
  }
  let models: CcSwitchModel[]
  try {
    models = source.parse(
      documents[0]!.body,
      documents.slice(1).map((document) => document.body)
    )
  } catch {
    throw new OfficialCatalogError(
      'invalid',
      'The official public model catalog format could not be read. Retry after it is updated.'
    )
  }
  if (models.length === 0 || models.length > 2048) {
    throw new OfficialCatalogError(
      'invalid',
      'The official public model catalog did not contain a valid model list.'
    )
  }
  const catalogSource = {
    kind: 'official-public' as const,
    url: source.url,
    fetchedAt: now
  }
  const unchanged =
    previous &&
    JSON.stringify(models) ===
      JSON.stringify(previous.models.map(({ catalogSource: _source, ...model }) => model))
  return {
    models: unchanged ? previous.models : models.map((model) => ({ ...model, catalogSource })),
    documents
  }
}
