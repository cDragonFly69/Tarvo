import type { CcSwitchProtocol } from '../../cc-switch/cc-switch-settings'
import type { TranslationProtocol } from '../../../shared/dravion-tools/chat-translation-contract'

const DEEPSEEK_API_HOST = 'api.deepseek.com'

export function translationProtocolForCcSwitch(
  baseUrl: string,
  protocol: CcSwitchProtocol
): TranslationProtocol {
  if (protocol === 'anthropic') {
    return 'anthropic'
  }
  if (new URL(baseUrl).hostname === DEEPSEEK_API_HOST) {
    return 'deepseek'
  }
  return protocol === 'chat-completions' ? 'openai-compatible' : 'responses'
}
