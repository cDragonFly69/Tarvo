import type { ImageApiFormat } from '../../../shared/tavro-tools/image-api-contract'
import type { CcSwitchRoute } from '../../../shared/cc-switch/cc-switch-types'
import type { ResolvedCcSwitchProvider } from '../../cc-switch/cc-switch-provider'
import type { MainHttpClient } from '../../network/http-client'
import type { ImageApiStore } from './image-api-store'
import { runApiStudioImage } from './image-api-transport'
import type { ImageStudioPorts } from './image-studio-sources'

export function inferDefaultImageFormat(baseUrl: string, model: string): ImageApiFormat {
  const lowerUrl = baseUrl.toLowerCase()
  const lowerModel = model.toLowerCase()
  if (lowerUrl.includes('generativelanguage.googleapis.com')) {
    return lowerModel.includes('imagen') ? 'gemini-imagen' : 'gemini-generate'
  }
  if (lowerModel.startsWith('gpt-image')) {
    return 'gpt-image'
  }
  if (lowerModel.includes('gemini') && lowerModel.includes('image')) {
    return 'openai-chat-image'
  }
  return 'openai-compatible'
}

export function createStudioApiSources(
  apis: ImageApiStore,
  fetch: MainHttpClient['fetch'],
  resolveProvider: (route: CcSwitchRoute) => Promise<ResolvedCcSwitchProvider>
): Pick<ImageStudioPorts, 'resolveApi' | 'resolveCcSwitch'> {
  return {
    resolveApi: async (ref, model) => {
      const saved = await apis.resolve(ref)
      const config = { ...saved, model: model ?? saved.model }
      return {
        name: `${config.name} · ${config.model}`,
        run: (prompt, signal, options) => runApiStudioImage(fetch, config, prompt, signal, options)
      }
    },
    resolveCcSwitch: async (source, model) => {
      if (source.credential.kind !== 'cc-switch') {
        throw new Error('不支持的 API 渠道凭据类型。')
      }
      const effectiveModel = model ?? source.credential.model
      const resolved = await resolveProvider({
        app: source.credential.app,
        providerId: source.credential.providerId,
        model: effectiveModel
      })
      const config = {
        name: source.name,
        model: effectiveModel,
        format: source.format ?? inferDefaultImageFormat(resolved.baseURL, effectiveModel),
        baseUrl: resolved.baseURL,
        key: resolved.key
      }
      return {
        name: `${config.name} · ${config.model}`,
        run: (prompt, signal, options) => runApiStudioImage(fetch, config, prompt, signal, options)
      }
    }
  }
}
