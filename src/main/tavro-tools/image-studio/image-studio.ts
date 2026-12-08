import { randomUUID } from 'node:crypto'
import type {
  ImageStudioAccount,
  ImageStudioJob,
  ImageStudioStartInput,
  StudioImageBytes,
  StudioReferenceImageInput
} from '../../../shared/tavro-tools/image-studio-contract'
import { imageStudioStartInput } from '../../../shared/tavro-tools/image-studio-contract'
import type { ImageRunResult } from './codex-image-run'
import { imageFailureDetail } from './image-studio-account-identity'
import { studioCodexAccounts } from './image-studio-accounts'
import {
  resolveStudioAccountSources,
  type ImageSource,
  type ImageSourceRunOptions,
  type ImageStudioPorts
} from './image-studio-sources'
import type { ImageStudioStore } from './image-studio-store'
import { assertSameStudioSubmission } from './image-studio-submission'
import { runKeyedSerializedOperation } from '../../../shared/concurrency/keyed-serialized-operations'

export type { ImageSource, ImageSourceRunOptions }

type QueuedJobEntry = {
  job: ImageStudioJob
  referenceImages?: readonly StudioReferenceImageInput[]
}

export class ImageStudio {
  private active: { id: string; controller: AbortController; done: Promise<void> } | undefined
  private readonly pendingQueue: QueuedJobEntry[] = []
  private probing: Promise<ImageStudioAccount[]> | undefined
  private readonly commands = new Map<string, Promise<void>>()
  private readonly ready: Promise<void>
  private stopping = false

  constructor(
    private readonly store: ImageStudioStore,
    private readonly cwd: string,
    private readonly ports: ImageStudioPorts
  ) {
    this.ready = this.recover()
  }

  private async recover(): Promise<void> {
    for (const job of await this.store.list()) {
      if (job.state === 'running' || job.state === 'queued') {
        const state = job.state === 'running' ? 'unconfirmed' : 'cancelled'
        await this.store.save({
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

  async list(): Promise<ImageStudioJob[]> {
    await this.ready
    return this.store.list()
  }

  whenReady(): Promise<void> {
    return this.ready
  }

  async accounts(): Promise<ImageStudioAccount[]> {
    await this.ready
    this.probing ??= this.probeAccounts().finally(() => {
      this.probing = undefined
    })
    return this.probing
  }

  private async probeAccounts(): Promise<ImageStudioAccount[]> {
    const [codexState, agyAccounts] = await Promise.all([
      this.ports.listAccounts(),
      this.ports.listAntigravityAccounts?.() ?? Promise.resolve([])
    ])
    const accounts = studioCodexAccounts(codexState)
    const output: ImageStudioAccount[] = []
    for (const account of accounts) {
      const probed = await this.ports.probe(account, this.cwd)
      output.push({ ...probed, provider: 'codex' })
    }
    return [...output, ...agyAccounts]
  }

  start(raw: ImageStudioStartInput): Promise<ImageStudioJob> {
    const input = imageStudioStartInput.parse(raw)
    return runKeyedSerializedOperation(this.commands, input.id, async () => {
      await this.ready
      if (this.stopping) {
        throw new Error('生图服务正在关闭。')
      }
      return this.enqueue(input)
    })
  }

  private async enqueue(input: ImageStudioStartInput): Promise<ImageStudioJob> {
    const { referenceImages, ...persistedFields } = input
    const normalizedFields = {
      ...persistedFields,
      ...(referenceImages && referenceImages.length > 0
        ? { referenceImageCount: referenceImages.length }
        : {})
    }
    const previous = await this.store.get(input.id)
    if (previous) {
      assertSameStudioSubmission(previous, normalizedFields)
      return previous
    }

    const job: ImageStudioJob = {
      ...normalizedFields,
      createdAt: new Date().toISOString(),
      state: 'queued',
      images: [],
      attempts: []
    }
    await this.store.save(job)
    this.pendingQueue.push({ job, referenceImages })
    this.drainQueue()
    return job
  }

  private drainQueue(): void {
    if (this.stopping || this.active || this.pendingQueue.length === 0) {
      return
    }
    const next = this.pendingQueue.shift()!
    const current = next.job
    const controller = new AbortController()
    const done = this.run(current, controller.signal, next.referenceImages)
      .catch(async (error: unknown) => {
        const last = (await this.store.get(current.id)) ?? current
        const state =
          last.state === 'running'
            ? 'unconfirmed'
            : controller.signal.aborted
              ? 'cancelled'
              : 'failed'
        await this.store.save({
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
        this.drainQueue()
      })
      .catch((error: unknown) => {
        console.error('[image-studio] Could not record job status:', imageFailureDetail(error))
      })
    this.active = { id: current.id, controller, done }
  }

  cancel(id: string): Promise<void> {
    if (this.active?.id === id) {
      this.active.controller.abort()
    }
    return runKeyedSerializedOperation(this.commands, id, () => this.cancelQueued(id))
  }

  private async cancelQueued(id: string): Promise<void> {
    await this.ready
    if (this.active?.id === id) {
      this.active.controller.abort()
      return
    }
    const queuedIdx = this.pendingQueue.findIndex((entry) => entry.job.id === id)
    if (queuedIdx !== -1) {
      this.pendingQueue.splice(queuedIdx, 1)
      const job = await this.store.get(id)
      if (job && job.state === 'queued') {
        await this.store.save({ ...job, state: 'cancelled' })
      }
    }
  }

  deleteJob(id: string): Promise<void> {
    if (this.active?.id === id) {
      this.active.controller.abort()
    }
    return runKeyedSerializedOperation(this.commands, id, async () => {
      await this.cancelQueued(id)
      if (this.active?.id === id) {
        await this.active.done
      }
      await this.store.removeJob(id)
    })
  }

  async shutdown(): Promise<void> {
    this.stopping = true
    this.active?.controller.abort()
    await this.ready
    await Promise.all(this.commands.values())
    for (const entry of this.pendingQueue.splice(0)) {
      await this.store.save({ ...entry.job, state: 'cancelled' })
    }
    await this.active?.done
  }

  file(jobId: string, imageId: string, revision: string): Promise<StudioImageBytes> {
    return this.store.file(jobId, imageId, revision)
  }

  private async run(
    initial: ImageStudioJob,
    signal: AbortSignal,
    referenceImages?: readonly StudioReferenceImageInput[]
  ): Promise<void> {
    let job = initial
    let sources: ImageSource[]
    if (job.apiProfile) {
      if (!this.ports.resolveApi) {
        throw new Error('生图 API 服务不可用。')
      }
      sources = [await this.ports.resolveApi(job.apiProfile, job.model)]
    } else if (job.ccSwitchSource) {
      if (!this.ports.resolveCcSwitch) {
        throw new Error('已配置 API 渠道服务不可用。')
      }
      sources = [await this.ports.resolveCcSwitch(job.ccSwitchSource, job.model)]
    } else {
      sources = await resolveStudioAccountSources(this.ports, job.accountIds, job.model)
    }

    const runOptions: ImageSourceRunOptions = {
      aspectRatio: job.aspectRatio,
      quality: job.quality,
      referenceImages
    }

    for (const source of sources) {
      let result: ImageRunResult | undefined
      do {
        if (signal.aborted) {
          await this.store.save({ ...job, state: 'cancelled' })
          return
        }
        const accountName = source.name
        const attemptId = randomUUID()
        job = {
          ...job,
          state: 'running',
          attempts: [...job.attempts, { id: attemptId, accountName, state: 'running' }]
        }
        await this.store.save(job)
        signal.throwIfAborted()
        result = await source.run(job.prompt, signal, runOptions)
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
          job = await this.store.saveImage(job, result, accountName)
          if (job.state === 'completed') {
            return
          }
        } else if (result.state !== 'quota') {
          await this.store.save({ ...job, state: result.state, error: detail })
          return
        } else if (!job.rotateOnQuota || signal.aborted) {
          await this.store.save({
            ...job,
            state: signal.aborted ? 'cancelled' : 'paused',
            error: detail
          })
          return
        } else {
          job = { ...job, state: 'queued' }
          await this.store.save(job)
        }
      } while (result.state === 'completed')
    }
    await this.store.save({
      ...job,
      state: 'paused',
      error: '所选账号的额度均已用尽，已生成的图片已保留。'
    })
  }
}
