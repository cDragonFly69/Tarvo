import { LayoutGrid, Sparkles } from 'lucide-react'
import {
  ClaudeIcon,
  GeminiIcon,
  MiniMaxIcon,
  OpenAIIcon
} from '@/components/status-bar/accounts/provider-icons'
import deepseekColor from '@/assets/connector-brands/deepseek-color.svg?url'
import zhipuColor from '@/assets/connector-brands/zhipu-color.svg?url'
import qwenColor from '@/assets/connector-brands/qwen-color.svg?url'
import kimiColor from '@/assets/connector-brands/kimi-color.svg?url'
import mistralColor from '@/assets/connector-brands/mistral-color.svg?url'
import { nativeChatModelBrand, type NativeChatModelBrand } from './native-chat-model-brand'

const colorIcons: Record<'deepseek' | 'zhipu' | 'qwen' | 'kimi' | 'mistral', string> = {
  deepseek: deepseekColor,
  zhipu: zhipuColor,
  qwen: qwenColor,
  kimi: kimiColor,
  mistral: mistralColor
}

function XaiMark({ size }: { size: number }): React.JSX.Element {
  return (
    <svg
      aria-hidden
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="currentColor"
      fillRule="evenodd"
      xmlns="http://www.w3.org/2000/svg"
      className="shrink-0"
    >
      <path d="M6.469 8.776L16.512 23h-4.464L2.005 8.776H6.47zm-.004 7.9l2.233 3.164L6.467 23H2l4.465-6.324zM22 2.582V23h-3.659V7.764L22 2.582zM22 1l-9.952 14.095-2.233-3.163L17.533 1H22z" />
    </svg>
  )
}

export function NativeChatBrandIcon({
  brand,
  size = 16
}: {
  brand: NativeChatModelBrand | 'all'
  size?: number
}) {
  switch (brand) {
    case 'openai':
      return <OpenAIIcon size={size} />
    case 'anthropic':
      return <ClaudeIcon size={size} />
    case 'google':
      return <GeminiIcon size={size} className="block shrink-0" />
    case 'xai':
      return <XaiMark size={size} />
    case 'minimax':
      return <MiniMaxIcon size={size} />
    case 'all':
      return <LayoutGrid size={size} />
    case 'other':
      return <Sparkles size={size} />
    default:
      return (
        <img
          src={colorIcons[brand]}
          alt=""
          aria-hidden="true"
          width={size}
          height={size}
          className="block shrink-0 object-contain"
          style={{ width: size, height: size }}
        />
      )
  }
}

export function NativeChatModelIcon({
  model,
  label,
  fallbackBrand,
  size = 14
}: {
  model: string | undefined
  label?: string
  fallbackBrand?: NativeChatModelBrand
  size?: number
}): React.JSX.Element {
  const detected = nativeChatModelBrand(model, label)
  const brand = detected !== 'other' ? detected : (fallbackBrand ?? 'other')
  return (
    <span aria-hidden className="flex shrink-0 items-center" data-model-brand={brand}>
      <NativeChatBrandIcon brand={brand} size={size} />
    </span>
  )
}
