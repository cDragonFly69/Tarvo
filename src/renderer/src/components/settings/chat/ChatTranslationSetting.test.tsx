// @vitest-environment happy-dom

import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  DEFAULT_LOCAL_TRANSLATION_SETTINGS,
  EMPTY_LOCAL_TRANSLATION_STATUS,
  type LocalTranslationModelId,
  type LocalTranslationSettingsPatch,
  type TranslationMode,
  type TranslationState
} from '../../../../../shared/tavro-tools/chat-translation-contract'
import { observeNativeChatTranslationState } from '@/components/native-chat/translation/native-chat-translation-state'
import { ChatTranslationSetting } from './ChatTranslationSetting'

function makeState(overrides: Partial<TranslationState> = {}): TranslationState {
  return {
    outgoing: false,
    incoming: false,
    mode: 'local',
    local: { ...DEFAULT_LOCAL_TRANSLATION_SETTINGS },
    localStatus: { ...EMPTY_LOCAL_TRANSLATION_STATUS },
    source: { kind: 'profile', id: '11111111-1111-4111-8111-111111111111' },
    profiles: [
      {
        id: '11111111-1111-4111-8111-111111111111',
        name: 'DeepSeek 官方',
        protocol: 'deepseek',
        baseUrl: 'https://api.deepseek.com',
        model: 'deepseek-chat'
      }
    ],
    revision: 1,
    ...overrides
  }
}

let currentState: TranslationState
const setFlag = vi.fn(async (direction: 'outgoing' | 'incoming', enabled: boolean) => {
  currentState = { ...currentState, [direction]: enabled, revision: currentState.revision + 1 }
  return currentState
})
const setMode = vi.fn(async (mode: TranslationMode) => {
  currentState = { ...currentState, mode, revision: currentState.revision + 1 }
  return currentState
})
const setLocalSettings = vi.fn(async (patch: LocalTranslationSettingsPatch) => {
  currentState = {
    ...currentState,
    local: { ...currentState.local, ...patch },
    revision: currentState.revision + 1
  }
  return currentState
})
const installLocalModel = vi.fn(async (modelId: LocalTranslationModelId) => {
  currentState = {
    ...currentState,
    mode: 'local',
    local: { ...currentState.local, modelId },
    localStatus: {
      installedModels: [modelId],
      engineInstalled: true,
      runtimeState: 'running',
      activeModelId: modelId,
      installState: { status: 'idle' }
    },
    revision: currentState.revision + 1
  }
  return currentState
})
const cancelLocalInstall = vi.fn(async () => {
  currentState = {
    ...currentState,
    localStatus: { ...currentState.localStatus, installState: { status: 'idle' } }
  }
  return currentState
})
const removeLocalModel = vi.fn(async (modelId: LocalTranslationModelId) => {
  currentState = {
    ...currentState,
    localStatus: {
      ...currentState.localStatus,
      installedModels: currentState.localStatus.installedModels.filter((id) => id !== modelId),
      runtimeState: 'stopped',
      activeModelId: null
    }
  }
  return currentState
})

beforeEach(() => {
  currentState = makeState()
  observeNativeChatTranslationState(currentState)
  vi.clearAllMocks()
  Object.assign(window, {
    api: {
      ...(window as unknown as { api?: Record<string, unknown> }).api,
      nativeChatTranslation: {
        state: async () => currentState,
        setFlag,
        setMode,
        setLocalSettings,
        installLocalModel,
        cancelLocalInstall,
        removeLocalModel,
        providers: async () => [],
        saveProfile: async () => currentState,
        selectSource: async () => currentState,
        onChanged: () => () => {}
      }
    }
  })
})

afterEach(() => {
  cleanup()
})

describe('ChatTranslationSetting', () => {
  it('renders local mode controls with plain-language copy and completes one-click install', async () => {
    const { container } = render(<ChatTranslationSetting />)

    expect(screen.getByText('Translate before sending')).toBeTruthy()
    expect(screen.getByText('Translate completed replies')).toBeTruthy()
    expect(screen.getByRole('radio', { name: '本机免费' }).getAttribute('aria-checked')).toBe(
      'true'
    )
    expect(screen.getByRole('radio', { name: '使用 API' }).getAttribute('aria-checked')).toBe(
      'false'
    )

    expect(screen.getByText('本地模型')).toBeTruthy()
    expect(screen.getByText('安装后自动启用，免密钥、离线可用')).toBeTruthy()
    expect(screen.getByText('空闲自动休眠')).toBeTruthy()
    expect(screen.getByText('10 分钟不用自动释放内存')).toBeTruthy()

    // Ensure no engineering jargon appears in user-facing text.
    expect(container.textContent).not.toMatch(
      /llama\.cpp|llama-server|GGUF|Metal|127\.0\.0\.1|OpenAI-compatible|Wave|SSE/i
    )

    fireEvent.click(screen.getByRole('button', { name: '一键安装' }))
    await waitFor(() => expect(installLocalModel).toHaveBeenCalledWith('qwen2.5-3b'))
    await waitFor(() => expect(screen.getByText('已启用')).toBeTruthy())

    // Remove requires inline confirmation.
    fireEvent.click(screen.getByRole('button', { name: '清理' }))
    fireEvent.click(screen.getByRole('button', { name: '确认清理' }))
    await waitFor(() => expect(removeLocalModel).toHaveBeenCalledWith('qwen2.5-3b'))
  })

  it('shows live download progress with cancel button and sleeping status', async () => {
    currentState = makeState({
      localStatus: {
        installedModels: [],
        engineInstalled: false,
        runtimeState: 'stopped',
        activeModelId: null,
        installState: {
          status: 'downloading',
          modelId: 'qwen2.5-3b',
          phase: 'model',
          downloadedBytes: 640,
          totalBytes: 1000,
          percent: 64,
          bytesPerSec: 18.2 * 1024 * 1024
        }
      }
    })
    observeNativeChatTranslationState(currentState)

    render(<ChatTranslationSetting />)
    expect(screen.getByRole('progressbar').getAttribute('aria-valuenow')).toBe('64')
    expect(screen.getByText('64% · 18.2 MB/s')).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    await waitFor(() => expect(cancelLocalInstall).toHaveBeenCalled())

    // Simulate installed + sleeping state.
    observeNativeChatTranslationState(
      makeState({
        localStatus: {
          installedModels: ['qwen2.5-3b'],
          engineInstalled: true,
          runtimeState: 'sleeping',
          activeModelId: null,
          installState: { status: 'idle' }
        }
      })
    )
    await waitFor(() => expect(screen.getByText('已就绪 · 已休眠')).toBeTruthy())
  })

  it('toggles idle sleep and switches between local and API modes without losing API config', async () => {
    render(<ChatTranslationSetting />)

    const idleSwitch = screen.getByRole('switch', { name: '空闲自动休眠' })
    fireEvent.click(idleSwitch)
    await waitFor(() => expect(setLocalSettings).toHaveBeenCalledWith({ idleSleepEnabled: false }))

    fireEvent.click(screen.getByRole('radio', { name: '使用 API' }))
    await waitFor(() => expect(setMode).toHaveBeenCalledWith('api'))

    // Existing saved API profile is still intact and visible!
    await waitFor(() => expect(screen.getByText('DeepSeek 官方')).toBeTruthy())

    fireEvent.click(screen.getByRole('radio', { name: '本机免费' }))
    await waitFor(() => expect(setMode).toHaveBeenCalledWith('local'))
    expect(currentState.source).toEqual({
      kind: 'profile',
      id: '11111111-1111-4111-8111-111111111111'
    })
    expect(currentState.profiles).toHaveLength(1)
  })
})
