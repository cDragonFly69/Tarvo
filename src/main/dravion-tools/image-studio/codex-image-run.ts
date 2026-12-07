import { mkdtemp } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { z } from 'zod'
import { lazyZodSchema } from '../../../shared/schema/lazy-zod-schema'
import type { StudioCodexAccount } from './image-studio-accounts'
import type { StudioImageMime } from '../../../shared/dravion-tools/image-studio-contract'
import { removeTree } from '../../../shared/file-write/windows-transient-lock-removal'
import type { GlobalSettings } from '../../../shared/settings/global-settings-types'
import { openCodexAppServerConnection } from '../../codex/app-server/codex-app-server-connection'
import type { CodexAppServerConnection } from '../../codex/app-server/codex-app-server-connection-types'
import { isCodexAppServerRequestError } from '../../codex/app-server/codex-app-server-request-error'
import { isCodexHistorySharedAcrossAccounts } from '../../codex-accounts/runtime-home/routing/codex-history-sharing'
import { getSystemCodexHomePath } from '../../codex/configuration/homes/codex-home-paths'
import {
  prepareStudioCodexLaunch,
  readStudioAccount,
  requireStudioImageGeneration
} from './codex-image-account'
import { imageFailureDetail } from './image-studio-account-identity'
import { readCodexStudioImage } from './codex-studio-image-file'

const TURN_TIMEOUT_MS = 5 * 60_000
const INTERRUPT_TIMEOUT_MS = 8_000
const THREAD_REPLY = lazyZodSchema(() => z.object({ thread: z.object({ id: z.string().uuid() }) }))
const TURN_REPLY = lazyZodSchema(() => z.object({ turn: z.object({ id: z.string().min(1) }) }))
const PROVIDER_ERROR = lazyZodSchema(() =>
  z.object({ message: z.string().optional(), codexErrorInfo: z.unknown() })
)
const COMPLETED_TURN = lazyZodSchema(() =>
  z.object({
    threadId: z.string(),
    turn: z.object({
      id: z.string(),
      status: z.string(),
      error: PROVIDER_ERROR.nullable().optional()
    })
  })
)
const COMPLETED_IMAGE = lazyZodSchema(() =>
  z.object({
    threadId: z.string(),
    turnId: z.string(),
    item: z.object({
      type: z.literal('imageGeneration'),
      status: z.literal('completed'),
      savedPath: z.string().min(1)
    })
  })
)

export type ImageRunResult =
  | { state: 'completed'; mime: StudioImageMime; bytes: Buffer }
  | { state: 'quota' | 'failed' | 'cancelled' | 'unconfirmed'; detail?: string }

type TurnResult =
  | { state: 'closed' }
  | { state: 'ended'; turn: z.infer<typeof COMPLETED_TURN>['turn'] }

export async function runCodexStudioImage(input: {
  account: StudioCodexAccount
  settings: GlobalSettings
  prompt: string
  model?: string
  signal: AbortSignal
}): Promise<ImageRunResult> {
  const { signal } = input
  const cwd = await mkdtemp(join(tmpdir(), 'tavro-image-studio-'))
  let connection: CodexAppServerConnection | undefined
  let sent = false
  let terminal = false
  let threadId: string | undefined
  let turnId: string | undefined
  let turnTimer: NodeJS.Timeout | undefined
  let interruptTimer: NodeJS.Timeout | undefined
  const completion = Promise.withResolvers<TurnResult>()
  const images = new Map<string, string>()
  let earlyCompletion: z.infer<typeof COMPLETED_TURN>['turn'] | undefined
  const interrupt = (): void => {
    if (!threadId || !turnId || terminal || interruptTimer) {
      return
    }
    interruptTimer = setTimeout(() => completion.resolve({ state: 'closed' }), INTERRUPT_TIMEOUT_MS)
    void connection
      ?.request('turn/interrupt', { threadId, turnId }, { timeoutMs: INTERRUPT_TIMEOUT_MS })
      .catch(() => {
        completion.resolve({ state: 'closed' })
      })
  }
  signal.addEventListener('abort', interrupt, { once: true })
  try {
    signal.throwIfAborted()
    const { launch, home } = await prepareStudioCodexLaunch(input.account, input.settings, cwd)
    const sharedHome =
      input.account.source === 'managed' && isCodexHistorySharedAcrossAccounts(input.settings)
        ? getSystemCodexHomePath()
        : undefined
    connection = await openCodexAppServerConnection(launch, {
      onClose: () => completion.resolve({ state: 'closed' }),
      onServerRequest: ({ id }) =>
        connection?.respondWithError(
          id,
          -32601,
          'The image studio does not authorize additional tools.'
        ),
      onNotification: (method, raw) => {
        if (method === 'item/completed') {
          const result = COMPLETED_IMAGE.safeParse(raw)
          if (
            result.success &&
            result.data.threadId === threadId &&
            (!turnId || result.data.turnId === turnId) &&
            images.size < 12
          ) {
            images.set(result.data.turnId, result.data.item.savedPath)
          }
        }
        if (method === 'turn/completed') {
          const result = COMPLETED_TURN.safeParse(raw)
          if (result.success && result.data.threadId === threadId) {
            if (!turnId) {
              earlyCompletion = result.data.turn
            } else if (result.data.turn.id === turnId) {
              completion.resolve({ state: 'ended', turn: result.data.turn })
            }
          }
        }
      }
    })
    const account = await readStudioAccount(input.account, connection)
    if (!account.ready) {
      return { state: 'failed', detail: account.reason }
    }
    await requireStudioImageGeneration(connection)
    signal.throwIfAborted()
    const opened = THREAD_REPLY.parse(
      await connection.request('thread/start', {
        cwd,
        ephemeral: true,
        modelProvider: 'openai',
        ...(input.model ? { model: input.model } : {}),
        approvalPolicy: 'never',
        sandbox: 'read-only',
        developerInstructions:
          'Use the native image_generation tool exactly once to create the requested image. Do not use other tools or return a substitute. Follow the requested aspect ratio and composition.'
      })
    )
    threadId = opened.thread.id
    signal.throwIfAborted()
    sent = true
    const since = Date.now() - 2000
    const response = TURN_REPLY.parse(
      await connection.request('turn/start', {
        threadId,
        ...(input.model ? { model: input.model } : {}),
        input: [{ type: 'text', text: input.prompt, text_elements: [] }],
        effort: 'low'
      })
    )
    turnId = response.turn.id
    if (earlyCompletion?.id === turnId) {
      completion.resolve({ state: 'ended', turn: earlyCompletion })
    }
    if (signal.aborted) {
      interrupt()
    }
    turnTimer = setTimeout(() => completion.resolve({ state: 'closed' }), TURN_TIMEOUT_MS)
    const result = await completion.promise
    if (result.state === 'closed') {
      return { state: 'unconfirmed', detail: '没有收到 Codex 的结束回执，已停止后续生成。' }
    }
    terminal = true
    const { turn } = result
    if (turn.status === 'interrupted') {
      return { state: 'cancelled' }
    }
    if (
      turn.status === 'failed' &&
      turn.error?.codexErrorInfo === 'usageLimitExceeded' &&
      !images.has(turnId)
    ) {
      return { state: 'quota', detail: 'Codex 确认当前账号额度已用尽。' }
    }
    if (turn.status !== 'completed') {
      return {
        state: 'failed',
        detail: turn.error?.message
          ? imageFailureDetail(turn.error.message)
          : 'Codex 生图任务失败。'
      }
    }
    const path = images.get(turnId)
    if (!path) {
      return { state: 'failed', detail: 'Codex 已结束，但未返回可核实的原生图片。' }
    }
    return {
      state: 'completed',
      ...(await readCodexStudioImage({ home, sharedHome, threadId, path, since }))
    }
  } catch (error) {
    if (
      sent &&
      !terminal &&
      isCodexAppServerRequestError(error) &&
      error.method === 'turn/start' &&
      PROVIDER_ERROR.safeParse(error.data).data?.codexErrorInfo === 'usageLimitExceeded'
    ) {
      return { state: 'quota', detail: 'Codex 确认当前账号额度已用尽。' }
    }
    if (sent && !terminal && !isCodexAppServerRequestError(error)) {
      return { state: 'unconfirmed', detail: '无法确认 Codex 调用已结束。' }
    }
    return signal.aborted && !sent
      ? { state: 'cancelled' }
      : { state: 'failed', detail: imageFailureDetail(error) }
  } finally {
    signal.removeEventListener('abort', interrupt)
    clearTimeout(turnTimer)
    clearTimeout(interruptTimer)
    try {
      await connection?.close()
    } finally {
      await removeTree(cwd)
    }
  }
}
