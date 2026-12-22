import { homedir } from 'node:os'
import { join } from 'node:path'
import type { LocalTranslationModelId } from '../../../shared/tavro-tools/chat-translation-contract'

export type LocalTranslationModelSpec = {
  id: LocalTranslationModelId
  filename: string
  minBytes: number
  urls: readonly string[]
}

export const LOCAL_TRANSLATION_MODEL_SPECS: Record<
  LocalTranslationModelId,
  LocalTranslationModelSpec
> = {
  'qwen2.5-3b': {
    id: 'qwen2.5-3b',
    filename: 'Qwen2.5-3B-Instruct-Q4_K_M.gguf',
    minBytes: 1_500_000_000,
    urls: [
      'https://www.modelscope.cn/models/Qwen/Qwen2.5-3B-Instruct-GGUF/resolve/master/qwen2.5-3b-instruct-q4_k_m.gguf',
      'https://hf-mirror.com/Qwen/Qwen2.5-3B-Instruct-GGUF/resolve/main/qwen2.5-3b-instruct-q4_k_m.gguf',
      'https://huggingface.co/Qwen/Qwen2.5-3B-Instruct-GGUF/resolve/main/qwen2.5-3b-instruct-q4_k_m.gguf'
    ]
  },
  'qwen2.5-1.5b': {
    id: 'qwen2.5-1.5b',
    filename: 'Qwen2.5-1.5B-Instruct-Q4_K_M.gguf',
    minBytes: 800_000_000,
    urls: [
      'https://www.modelscope.cn/models/Qwen/Qwen2.5-1.5B-Instruct-GGUF/resolve/master/qwen2.5-1.5b-instruct-q4_k_m.gguf',
      'https://hf-mirror.com/Qwen/Qwen2.5-1.5B-Instruct-GGUF/resolve/main/qwen2.5-1.5b-instruct-q4_k_m.gguf',
      'https://huggingface.co/Qwen/Qwen2.5-1.5B-Instruct-GGUF/resolve/main/qwen2.5-1.5b-instruct-q4_k_m.gguf'
    ]
  },
  'qwen2.5-7b': {
    id: 'qwen2.5-7b',
    filename: 'Qwen2.5-7B-Instruct-Q4_K_M.gguf',
    minBytes: 3_500_000_000,
    urls: [
      // Official Qwen2.5-7B-Instruct-GGUF splits Q4_K_M into 2 shards; use single-file GGUF repos.
      'https://www.modelscope.cn/models/bartowski/Qwen2.5-7B-Instruct-GGUF/resolve/master/Qwen2.5-7B-Instruct-Q4_K_M.gguf',
      'https://hf-mirror.com/bartowski/Qwen2.5-7B-Instruct-GGUF/resolve/main/Qwen2.5-7B-Instruct-Q4_K_M.gguf',
      'https://huggingface.co/bartowski/Qwen2.5-7B-Instruct-GGUF/resolve/main/Qwen2.5-7B-Instruct-Q4_K_M.gguf'
    ]
  }
}

export const LOCAL_TRANSLATION_ENGINE_URLS_DARWIN_ARM64: readonly string[] = [
  'https://gh-proxy.com/https://github.com/ggml-org/llama.cpp/releases/download/b5092/llama-b5092-bin-macos-arm64.zip',
  'https://github.com/ggml-org/llama.cpp/releases/download/b5092/llama-b5092-bin-macos-arm64.zip'
]

export function defaultLocalTranslationDataRoot(): string {
  return join(homedir(), '.tavro')
}

export function localTranslationModelsDirectory(dataRoot: string): string {
  return join(dataRoot, 'models', 'translation')
}

export function localTranslationEngineDirectory(dataRoot: string): string {
  return join(dataRoot, 'bin', 'llama-server')
}

export function localTranslationModelFilePath(
  dataRoot: string,
  modelId: LocalTranslationModelId
): string {
  return join(
    localTranslationModelsDirectory(dataRoot),
    LOCAL_TRANSLATION_MODEL_SPECS[modelId].filename
  )
}

export function localTranslationEngineBinaryPath(dataRoot: string): string {
  return join(
    localTranslationEngineDirectory(dataRoot),
    process.platform === 'win32' ? 'llama-server.exe' : 'llama-server'
  )
}
