// Adapted from CLIProxyAPI Responses tool identities at ce07d189 (MIT).
import { createHash } from 'node:crypto'
import {
  ModelProtocolError,
  protocolArray,
  protocolName,
  protocolObject,
  protocolText,
  type JsonObject,
  type ModelProtocol,
  type ModelRequest,
  type ModelTool
} from './model-protocol-types'

function optionalText(value: unknown): string | undefined {
  return value === undefined ? undefined : protocolText(value)
}

function qualifiedName(name: string, namespace?: string): string {
  const raw = namespace ? `${namespace}__${name}` : name
  if (/^[a-zA-Z0-9_-]{1,64}$/.test(raw)) {
    return raw
  }
  const hash = createHash('sha256')
    .update(JSON.stringify([namespace, name]))
    .digest('hex')
    .slice(0, 16)
  return `${raw.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 47)}_${hash}`
}

function customFormat(value: unknown): JsonObject | undefined {
  if (value === undefined) {
    return undefined
  }
  const format = protocolObject(value)
  if (format.type === 'text') {
    return { type: 'text' }
  }
  if (format.type !== 'grammar' || !['lark', 'regex'].includes(String(format.syntax))) {
    throw new ModelProtocolError('Unsupported custom tool format.')
  }
  return { type: 'grammar', syntax: format.syntax, definition: protocolText(format.definition) }
}

export function readModelTools(body: JsonObject, protocol: ModelProtocol): ModelTool[] {
  const output: ModelTool[] = []
  const collect = (value: unknown, namespace?: string, namespaceDescription?: string): void => {
    for (const raw of protocolArray(value ?? [])) {
      const row = protocolObject(raw)
      if (protocol === 'responses' && row.type === 'namespace') {
        if (namespace) {
          throw new ModelProtocolError('Nested tool namespaces cannot be translated.')
        }
        collect(row.tools, protocolName(row.name), optionalText(row.description))
        continue
      }
      const fn = protocol === 'chat-completions' ? protocolObject(row.function) : row
      const custom = protocol === 'responses' && row.type === 'custom'
      if (
        protocol === 'anthropic'
          ? row.type && row.type !== 'custom'
          : !custom && row.type !== 'function'
      ) {
        throw new ModelProtocolError(
          `The selected API cannot execute tool type ${String(row.type)}.`
        )
      }
      if (fn.strict !== undefined && typeof fn.strict !== 'boolean') {
        throw new ModelProtocolError('Tool strict must be a boolean.')
      }
      const localName = protocolName(fn.name)
      const tool: ModelTool = {
        name: qualifiedName(localName, namespace),
        localName,
        namespace,
        namespaceDescription,
        description: optionalText(fn.description),
        parameters: custom
          ? {
              type: 'object',
              properties: { input: { type: 'string' } },
              required: ['input'],
              additionalProperties: false
            }
          : protocolObject(
              protocol === 'anthropic'
                ? fn.input_schema
                : (fn.parameters ?? { type: 'object', properties: {} })
            ),
        ...(custom ? { custom: true, customFormat: customFormat(fn.format) } : {}),
        ...(typeof fn.strict === 'boolean' ? { strict: fn.strict } : {})
      }
      const previous = output.find(
        (entry) => entry.localName === localName && entry.namespace === namespace
      )
      if (previous) {
        if (JSON.stringify(previous) !== JSON.stringify(tool)) {
          throw new ModelProtocolError('Conflicting declarations for the same tool identity.')
        }
        continue
      }
      output.push(tool)
    }
  }
  collect(body.tools)
  if (protocol === 'responses' && Array.isArray(body.input)) {
    for (const item of body.input.map(protocolObject)) {
      if (item.type === 'additional_tools') {
        collect(item.tools)
      }
    }
  }
  const used = new Set<string>()
  return output.map((tool) => {
    let name = tool.name
    if (used.has(name)) {
      const hash = createHash('sha256')
        .update(JSON.stringify([tool.namespace, tool.localName]))
        .digest('hex')
        .slice(0, 16)
      name = `${name.slice(0, 47)}_${hash}`
    }
    if (used.has(name)) {
      throw new ModelProtocolError('Tool names cannot be mapped without a collision.')
    }
    used.add(name)
    return { ...tool, name }
  })
}

export function findModelTool(
  tools: readonly ModelTool[],
  name: string,
  namespace?: string
): ModelTool | undefined {
  if (namespace !== undefined) {
    return tools.find(
      (tool) => tool.namespace === namespace && (tool.localName ?? tool.name) === name
    )
  }
  const exact = tools.find((tool) => tool.name === name)
  if (exact) {
    return exact
  }
  const local = tools.filter((tool) => tool.localName === name)
  if (local.length > 1) {
    throw new ModelProtocolError('Tool identity is ambiguous without its namespace.')
  }
  return local[0]
}

export function modelToolName(
  tools: readonly ModelTool[],
  name: unknown,
  namespace?: unknown
): string {
  const local = protocolName(name)
  const scope = namespace === undefined ? undefined : protocolName(namespace)
  return findModelTool(tools, local, scope)?.name ?? qualifiedName(local, scope)
}

export function modelToolDescription(tool: ModelTool): string | undefined {
  if (!tool.custom) {
    return tool.description
  }
  const grammar =
    tool.customFormat?.type === 'grammar'
      ? `The input string must follow this ${protocolText(tool.customFormat.syntax)} grammar:\n${protocolText(tool.customFormat.definition)}`
      : ''
  return [
    tool.description,
    'Supply the exact freeform tool input in the JSON string property "input".',
    grammar
  ]
    .filter(Boolean)
    .join('\n\n')
}

export function readModelToolChoice(
  value: unknown,
  protocol: ModelProtocol,
  tools: readonly ModelTool[]
): ModelRequest['choice'] {
  if (value === undefined) {
    return undefined
  }
  if (value === 'auto' || value === 'none' || value === 'required') {
    return value
  }
  const row = protocolObject(value)
  if (row.type === 'auto' || row.type === 'none') {
    return row.type
  }
  if (protocol === 'anthropic' && row.type === 'any') {
    return 'required'
  }
  const allowed =
    protocol === 'anthropic'
      ? ['tool']
      : protocol === 'responses'
        ? ['function', 'custom']
        : ['function']
  if (!allowed.includes(String(row.type))) {
    throw new ModelProtocolError('Unsupported tool choice.')
  }
  const identity = protocol === 'chat-completions' ? protocolObject(row.function) : row
  const tool = findModelTool(tools, protocolName(identity.name), optionalText(identity.namespace))
  if (!tool) {
    throw new ModelProtocolError('The chosen tool was not offered.')
  }
  return { name: tool.name }
}

export function responsesToolIdentity(tool: ModelTool): JsonObject {
  return {
    name: tool.localName ?? tool.name,
    ...(tool.namespace ? { namespace: tool.namespace } : {})
  }
}

export function writeResponsesTools(tools: readonly ModelTool[]): JsonObject[] {
  const output: JsonObject[] = []
  const namespaces = new Map<string, JsonObject & { tools: JsonObject[] }>()
  for (const tool of tools) {
    const row = {
      name: tool.localName ?? tool.name,
      description: tool.description,
      ...(tool.custom
        ? { type: 'custom', format: tool.customFormat }
        : { type: 'function', parameters: tool.parameters, strict: tool.strict })
    }
    if (!tool.namespace) {
      output.push(row)
      continue
    }
    let group = namespaces.get(tool.namespace)
    if (!group) {
      group = {
        type: 'namespace',
        name: tool.namespace,
        description: tool.namespaceDescription,
        tools: []
      }
      namespaces.set(tool.namespace, group)
      output.push(group)
    }
    group.tools.push(row)
  }
  return output
}
