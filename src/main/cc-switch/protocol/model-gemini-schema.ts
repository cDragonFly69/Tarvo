import type { JsonObject } from './model-protocol-types'

const VALID_GEMINI_TYPES = new Set(['string', 'number', 'integer', 'boolean', 'array', 'object'])
const VALID_GEMINI_FORMATS: Readonly<Record<string, ReadonlySet<string>>> = {
  string: new Set(['enum', 'date-time']),
  number: new Set(['float', 'double']),
  integer: new Set(['int32', 'int64'])
}

type SchemaContext = {
  defs: Readonly<Record<string, JsonObject>>
  activeRefs: ReadonlySet<string>
}

function isPlainObject(value: unknown): value is JsonObject {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function collectRootDefinitions(root: unknown): Record<string, JsonObject> {
  if (!isPlainObject(root)) {
    return {}
  }
  const defs: Record<string, JsonObject> = {}
  for (const key of ['$defs', 'definitions'] as const) {
    const bucket = root[key]
    if (isPlainObject(bucket)) {
      for (const [name, schema] of Object.entries(bucket)) {
        if (isPlainObject(schema)) {
          defs[name] = schema
        }
      }
    }
  }
  return defs
}

function resolveLocalRef(ref: string, ctx: SchemaContext): JsonObject | null {
  const match = /^#\/(?:\$defs|definitions)\/([^/]+)$/.exec(ref)
  if (!match) {
    return null
  }
  return ctx.defs[decodeURIComponent(match[1]!)] ?? null
}

function isNullOnlySchema(node: unknown): boolean {
  if (!isPlainObject(node)) {
    return false
  }
  if (node.type === 'null') {
    return true
  }
  return Array.isArray(node.type) && node.type.length === 1 && node.type[0] === 'null'
}

function mergeAllOf(source: JsonObject, branches: unknown[], ctx: SchemaContext): JsonObject {
  const mergedProps: JsonObject = isPlainObject(source.properties) ? { ...source.properties } : {}
  const mergedReq = new Set<string>(
    Array.isArray(source.required)
      ? source.required.filter((r): r is string => typeof r === 'string')
      : []
  )
  let fallbackBranch: JsonObject | undefined
  for (const item of branches) {
    const resolvedItem =
      isPlainObject(item) && typeof item.$ref === 'string'
        ? (resolveLocalRef(item.$ref, ctx) ?? item)
        : item
    if (!isPlainObject(resolvedItem)) {
      continue
    }
    fallbackBranch ??= resolvedItem
    if (isPlainObject(resolvedItem.properties)) {
      Object.assign(mergedProps, resolvedItem.properties)
    }
    if (Array.isArray(resolvedItem.required)) {
      for (const r of resolvedItem.required) {
        if (typeof r === 'string') {
          mergedReq.add(r)
        }
      }
    }
  }
  const { allOf: _allOf, ...rest } = source
  return Object.keys(mergedProps).length > 0
    ? {
        ...rest,
        type: 'object',
        properties: mergedProps,
        ...(mergedReq.size > 0 ? { required: [...mergedReq] } : {})
      }
    : { ...fallbackBranch, ...rest }
}

function sanitizeGeminiSchemaNode(value: unknown, ctx: SchemaContext, depth = 0): JsonObject {
  if (depth > 32 || !isPlainObject(value)) {
    return { type: 'string' }
  }

  let source: JsonObject = value
  let nextCtx = ctx

  if (typeof source.$ref === 'string') {
    const ref = source.$ref
    const resolved = !ctx.activeRefs.has(ref) ? resolveLocalRef(ref, ctx) : null
    const { $ref: _omittedRef, ...siblings } = source
    if (!resolved) {
      return {
        type: 'object',
        ...(typeof siblings.description === 'string' ? { description: siblings.description } : {}),
        ...(siblings.nullable === true ? { nullable: true } : {})
      }
    }
    const nextRefs = new Set(ctx.activeRefs)
    nextRefs.add(ref)
    nextCtx = { ...ctx, activeRefs: nextRefs }
    source = { ...resolved, ...siblings }
  }

  if (Array.isArray(source.allOf) && source.allOf.length > 0) {
    source = mergeAllOf(source, source.allOf, nextCtx)
  }

  const unionRaw = Array.isArray(source.anyOf)
    ? source.anyOf
    : Array.isArray(source.oneOf)
      ? source.oneOf
      : undefined

  let nullable = source.nullable === true
  const result: JsonObject = {}

  if (typeof source.description === 'string' && source.description.trim()) {
    result.description = source.description
  }

  if (unionRaw) {
    const nonNullBranches = unionRaw.filter((branch) => {
      if (isNullOnlySchema(branch)) {
        nullable = true
        return false
      }
      return isPlainObject(branch)
    })
    if (nonNullBranches.length === 1) {
      const unwrapped = sanitizeGeminiSchemaNode(nonNullBranches[0], nextCtx, depth + 1)
      return {
        ...unwrapped,
        ...(result.description && !unwrapped.description
          ? { description: result.description }
          : {}),
        ...(nullable || unwrapped.nullable === true ? { nullable: true } : {})
      }
    }
    if (nonNullBranches.length > 1) {
      result.anyOf = nonNullBranches.map((branch) =>
        sanitizeGeminiSchemaNode(branch, nextCtx, depth + 1)
      )
      if (nullable) {
        result.nullable = true
      }
      return result
    }
  }

  let resolvedType: string | undefined
  if (typeof source.type === 'string') {
    if (source.type === 'null') {
      nullable = true
      resolvedType = 'string'
    } else if (VALID_GEMINI_TYPES.has(source.type)) {
      resolvedType = source.type
    }
  } else if (Array.isArray(source.type)) {
    const types = source.type.filter((item): item is string => typeof item === 'string')
    if (types.includes('null')) {
      nullable = true
    }
    resolvedType = types.find((item) => item !== 'null' && VALID_GEMINI_TYPES.has(item))
  }

  if (!resolvedType) {
    if (isPlainObject(source.properties)) {
      resolvedType = 'object'
    } else if (source.items !== undefined) {
      resolvedType = 'array'
    } else if (Array.isArray(source.enum) || source.const !== undefined) {
      resolvedType =
        typeof source.const === 'number'
          ? Number.isInteger(source.const)
            ? 'integer'
            : 'number'
          : typeof source.const === 'boolean'
            ? 'boolean'
            : 'string'
    }
  }

  if (resolvedType) {
    result.type = resolvedType
  }
  if (nullable) {
    result.nullable = true
  }

  if (typeof source.format === 'string' && resolvedType) {
    const allowedFormats = VALID_GEMINI_FORMATS[resolvedType]
    if (allowedFormats?.has(source.format)) {
      result.format = source.format
    }
  }

  const rawEnum = Array.isArray(source.enum)
    ? source.enum
    : source.const !== undefined
      ? [source.const]
      : undefined
  if (rawEnum) {
    const nonNullEnum = rawEnum.filter((item) => {
      if (item === null) {
        result.nullable = true
        return false
      }
      return item !== undefined
    })
    if (
      nonNullEnum.length > 0 &&
      nonNullEnum.every((item): item is string => typeof item === 'string') &&
      (!result.type || result.type === 'string')
    ) {
      result.type = 'string'
      result.enum = nonNullEnum
    }
  }

  if (result.type === 'number' || result.type === 'integer') {
    if (typeof source.minimum === 'number' && Number.isFinite(source.minimum)) {
      result.minimum = source.minimum
    }
    if (typeof source.maximum === 'number' && Number.isFinite(source.maximum)) {
      result.maximum = source.maximum
    }
  }

  if (result.type === 'array' || source.items !== undefined) {
    result.type ??= 'array'
    if (Array.isArray(source.items)) {
      result.items =
        source.items.length > 0
          ? sanitizeGeminiSchemaNode(source.items[0], nextCtx, depth + 1)
          : { type: 'string' }
    } else if (isPlainObject(source.items)) {
      result.items = sanitizeGeminiSchemaNode(source.items, nextCtx, depth + 1)
    } else {
      result.items = { type: 'string' }
    }
    if (typeof source.minItems === 'number' && Number.isInteger(source.minItems)) {
      result.minItems = source.minItems
    }
    if (typeof source.maxItems === 'number' && Number.isInteger(source.maxItems)) {
      result.maxItems = source.maxItems
    }
  }

  if (result.type === 'object' || isPlainObject(source.properties)) {
    result.type ??= 'object'
    const propsSource = isPlainObject(source.properties) ? source.properties : {}
    const sanitizedProps: JsonObject = {}
    for (const [propName, propSchema] of Object.entries(propsSource)) {
      if (propSchema !== undefined) {
        sanitizedProps[propName] = sanitizeGeminiSchemaNode(propSchema, nextCtx, depth + 1)
      }
    }
    result.properties = sanitizedProps
    if (Array.isArray(source.required)) {
      const validRequired = source.required.filter(
        (key): key is string => typeof key === 'string' && key in sanitizedProps
      )
      if (validRequired.length > 0) {
        result.required = validRequired
      }
    }
  }

  if (!result.type && !result.anyOf) {
    result.type = 'object'
  }

  return result
}

export function sanitizeGeminiSchema(value: unknown): JsonObject {
  const defs = collectRootDefinitions(value)
  return sanitizeGeminiSchemaNode(value, { defs, activeRefs: new Set() }, 0)
}
