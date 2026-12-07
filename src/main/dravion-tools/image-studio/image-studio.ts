import { randomUUID } from 'node:crypto'
import { isDeepStrictEqual } from 'node:util'
import type { CodexRateLimitAccountsState } from '../../../shared/agent-accounts/managed-account-types'
import type {
  ImageStudioAccount,
  ImageStudioJob,
  ImageStudioStartInput,
  StudioImageBytes
} from '../../../shared/dravion-tools/image-studio-contract'
import type { runCodexStudioImage, ImageRunResult } from './codex-image-run'
import {
  imageFailureDetail,
  studioAccountIdentity,
  studioAccountName
} from './image-studio-account-identity'
import type { ImageStudioStore } from './image-studio-store'
import { imageStudioStartInput } from '../../../shared/dravion-tools/image-studio-contract'
import type { ImageApiProfileRef } from '../../../shared/dravion-tools/image-api-contract'
import { studioCodexAccounts, type StudioCodexAccount } from './image-studio-accounts'

type ImageSource = {
  name: string
  run: (prompt: string, signal: AbortSignal) => Promise<ImageRunResult>
}

type ImageStudioPorts = {
  resolveApi?: (ref: ImageApiProfileRef, model?: string) => ImageSource
  listAccounts: () => Promise<CodexRateLimitAccountsState>
  probe: (account: StudioCodexAccount, cwd: string) => Promise<ImageStudioAccount>
  run: (
    input: Omit<Parameters<typeof runCodexStudioImage>[0], 'settings'>
  ) => Promise<ImageRunResult>
}

export class ImageStudio {
  private active: { id: string; controller: AbortController } | undefined
  private probing: Promise<ImageStudioAccount[]> | undefined

  constructor(
    private readonly store: ImageStudioStore,
    private readonly cwd: string,
    private readonly ports: ImageStudioPorts
  ) {
    for (const job of store.list()) {
      if (job.state === 'running' || job.state === 'queued') {
        const state = job.state === 'running' ? 'unconfirmed' : 'cancelled'
        this.store.save({
          ...job,
          state,
          attempts: job.attempts.map((attempt) =>
            attempt.state === 'running' ? { ...attempt, state } : attempt
          ),
          error:
            state === 'unconfirmed'
              ? '上次退出前未收到调用的结束回执。'
              : '上次退出前尚未提交生成请求。'
        })
      }
    }
  }

  list(): ImageStudioJob[] {
    return this.store.list()
  }

  accounts(): Promise<ImageStudioAccount[]> {
    this.probing ??= this.probeAccounts().finally(() => {
      this.probing = undefined
    })
    return this.probing
  }

  private async probeAccounts(): Promise<ImageStudioAccount[]> {
    const accounts = studioCodexAccounts(await this.ports.listAccounts())
    const output: ImageStudioAccount[] = []
    for (const account of accounts) {
      output.push(await this.ports.probe(account, this.cwd))
    }
    return output
  }

  start(raw: ImageStudioStartInput): ImageStudioJob {
    const input = imageStudioStartInput.parse(raw)
    const previous = this.store.get(input.id)
    if (previous) {
      const { id, accountIds, prompt, count, rotateOnQuota, apiProfile, model } = previous
      const priorInput = {
        id,
        accountIds,
        prompt,
        count,
        rotateOnQuota,
        ...(apiProfile ? { apiProfile } : {}),
        ...(model ? { model } : {})
      }
      if (!isDeepStrictEqual(priorInput, input)) {
        throw new Error('此提交已用于其他生图要求。')
      }
      return previous
    }
    if (this.active) {
      throw new Error('当前批次仍在运行，请等待完成或停止。')
    }
    const controller = new AbortController()
    const job: ImageStudioJob = {
      ...input,
      createdAt: new Date().toISOString(),
      state: 'queued',
      images: [],
      attempts: []
    }
    this.store.save(job)
    this.active = { id: job.id, controller }
    void this.run(job, controller.signal)
      .catch((error: unknown) => {
        const last = this.store.get(job.id) ?? job
        const state =
          last.state === 'running'
            ? 'unconfirmed'
            : controller.signal.aborted
              ? 'cancelled'
              : 'failed'
        this.store.save({
          ...last,
          state,
          error: imageFailureDetail(error),
          attempts: last.attempts.map((attempt) =>
            attempt.state === 'running' ? { ...attempt, state } : attempt
          )
        })
      })
      .finally(() => {
        this.active = undefined
      })
      .catch((error: unknown) => {
        console.error('[image-studio] Could not record job status:', imageFailureDetail(error))
      })
    return job
  }

  cancel(id: string): void {
    if (this.active?.id === id) {
      this.active.controller.abort()
    }
  }

  shutdown(): void {
    this.active?.controller.abort()
  }

  file(jobId: string, imageId: string, revision: string): StudioImageBytes {
    return this.store.file(jobId, imageId, revision)
  }

  private async resolveAccounts(ids: string[]): Promise<StudioCodexAccount[]> {
    const accounts = studioCodexAccounts(await this.ports.listAccounts())
    const seen = new Set<string>()
    return ids.map((id) => {
      const account = accounts.find((entry) => entry.id === id)
      if (!account || account.managedHomeRuntime === 'wsl') {
        throw new Error('所选本机 Codex 账号已不可用，请重新选择。')
      }
      const identity = studioAccountIdentity(account)
      if (seen.has(identity)) {
        throw new Error('同一 Codex 账号不能重复加入批次。')
      }
      seen.add(identity)
      return account
    })
  }

  private async run(initial: ImageStudioJob, signal: AbortSignal): Promise<void> {
    let job = initial
    let sources: ImageSource[]
    if (job.apiProfile) {
      if (!this.ports.resolveApi) {
        throw new Error('生图 API 服务不可用。')
      }
      sources = [this.ports.resolveApi(job.apiProfile, job.model)]
    } else {
      const accounts = await this.resolveAccounts(job.accountIds)
      sources = accounts.map((account) => ({
        name: studioAccountName(account),
        run: (prompt, signal) => this.ports.run({ account, prompt, signal, model: job.model })
      }))
    }
    for (const source of sources) {
      let result: ImageRunResult | undefined
      do {
        if (signal.aborted) {
          this.store.save({ ...job, state: 'cancelled' })
          return
        }
        const accountName = source.name
        const attemptId = randomUUID()
        job = {
          ...job,
          state: 'running',
          attempts: [...job.attempts, { id: attemptId, accountName, state: 'running' }]
        }
        this.store.save(job)
        result = await source.run(job.prompt, signal)
        const detail = result.state === 'completed' ? undefined : result.detail
        job = {
          ...job,
          attempts: [
            ...job.attempts.slice(0, -1),
            { id: attemptId, accountName, state: result.state, detail }
          ]
        }
        if (result.state === 'completed') {
          job = { ...job, state: job.images.length + 1 === job.count ? 'completed' : 'queued' }
          job = this.store.saveImage(job, result, accountName)
          if (job.state === 'completed') {
            return
          }
        } else if (result.state !== 'quota') {
          this.store.save({ ...job, state: result.state, error: detail })
          return
        } else if (!job.rotateOnQuota || signal.aborted) {
          this.store.save({ ...job, state: signal.aborted ? 'cancelled' : 'paused', error: detail })
          return
        } else {
          job = { ...job, state: 'queued' }
          this.store.save(job)
        }
      } while (result.state === 'completed')
    }
    this.store.save({
      ...job,
      state: 'paused',
      error: '所选账号的额度均已用尽，已生成的图片已保留。'
    })
  }
}
