import {
  ModelProtocolError,
  plainModelContent,
  protocolJsonObject,
  type JsonObject,
  type ModelContent,
  type ModelRequest
} from './model-protocol-types'
import { modelToolDescription } from './model-tools'
import { sanitizeGeminiSchema } from './model-gemini-schema'

function geminiPart(part: ModelContent): JsonObject {
  if (part.type === 'text') {
    return { text: part.text }
  }
  const match = /^data:([^;]+);base64,(.+)$/.exec(part.image_url.url)
  if (!match) {
    throw new ModelProtocolError('Gemini image inputs require a base64 data URL.')
  }
  return { inlineData: { mimeType: match[1], data: match[2] } }
}

function pushTurn(
  contents: { role: 'user' | 'model'; parts: JsonObject[] }[],
  role: 'user' | 'model',
  parts: JsonObject[]
): void {
  if (parts.length === 0) {
    return
  }
  const last = contents.at(-1)
  if (last && last.role === role) {
    last.parts.push(...parts)
  } else {
    contents.push({ role, parts })
  }
}

export function writeGeminiRequest(request: ModelRequest): JsonObject {
  const systemText = request.messages
    .filter((message) => message.role === 'system')
    .map((message) => plainModelContent(message.content))
    .filter(Boolean)
    .join('\n\n')

  const callNames = new Map<string, string>()
  for (const message of request.messages) {
    for (const call of message.calls ?? []) {
      callNames.set(call.id, call.name)
    }
  }

  const contents: { role: 'user' | 'model'; parts: JsonObject[] }[] = []
  for (const message of request.messages) {
    if (message.role === 'system') {
      continue
    }
    if (message.role === 'tool') {
      const callId = message.callId ?? 'tool'
      const name = callNames.get(callId) ?? callId
      const text = plainModelContent(message.content)
      pushTurn(contents, 'user', [
        {
          functionResponse: {
            name,
            response: message.isError ? { error: text } : { result: text }
          }
        }
      ])
      continue
    }
    const role = message.role === 'assistant' ? 'model' : 'user'
    const parts: JsonObject[] = message.content.map(geminiPart)
    if (message.role === 'assistant' && message.calls?.length) {
      for (const call of message.calls) {
        parts.push({
          functionCall: {
            name: call.name,
            args: protocolJsonObject(call.arguments)
          }
        })
      }
    }
    pushTurn(contents, role, parts)
  }

  const generationConfig: JsonObject = {
    ...(request.maxTokens === undefined ? {} : { maxOutputTokens: request.maxTokens }),
    ...(request.temperature === undefined ? {} : { temperature: request.temperature }),
    ...(request.topP === undefined ? {} : { topP: request.topP }),
    ...(request.stop?.length ? { stopSequences: request.stop } : {}),
    ...(request.effort ? { thinkingConfig: { includeThoughts: true } } : {})
  }

  const toolConfig = request.choice
    ? {
        functionCallingConfig:
          typeof request.choice === 'string'
            ? {
                mode:
                  request.choice === 'none'
                    ? 'NONE'
                    : request.choice === 'required'
                      ? 'ANY'
                      : 'AUTO'
              }
            : {
                mode: 'ANY',
                allowedFunctionNames: [request.choice.name]
              }
      }
    : undefined

  return {
    ...(systemText ? { systemInstruction: { parts: [{ text: systemText }] } } : {}),
    contents,
    ...(request.tools.length
      ? {
          tools: [
            {
              functionDeclarations: request.tools.map((tool) => ({
                name: tool.name,
                ...(modelToolDescription(tool) ? { description: modelToolDescription(tool) } : {}),
                parameters: sanitizeGeminiSchema(tool.parameters)
              }))
            }
          ]
        }
      : {}),
    ...(toolConfig ? { toolConfig } : {}),
    ...(Object.keys(generationConfig).length ? { generationConfig } : {})
  }
}
