import type {
  RustAdmissionClient,
  RustProcessGrowthSample,
  RustProcessRow,
  RustSessionRootSpec
} from '../../rust-runtime/rust-admission-client'
import type { ProcessGrowthLimits, ProcessGrowthVerdict } from './process-growth-breaker'

export class RustProcessGrowthBreaker {
  private initialized = false

  constructor(
    private readonly client: RustAdmissionClient,
    private readonly monitorId: string
  ) {}

  private async ensureCreated(): Promise<void> {
    if (this.initialized) {
      return
    }
    await this.client.growthCreate(this.monitorId)
    this.initialized = true
  }

  async evaluate(
    sample: RustProcessGrowthSample,
    limits?: ProcessGrowthLimits
  ): Promise<ProcessGrowthVerdict> {
    await this.ensureCreated()
    return this.client.growthEvaluate(this.monitorId, sample, limits)
  }

  async sampleOs(args: {
    rootPid: number
    sessions: RustSessionRootSpec[]
    skipRoots?: number[]
    limits?: ProcessGrowthLimits
    nowMs?: number
  }): Promise<ProcessGrowthVerdict> {
    await this.ensureCreated()
    return this.client.growthSampleOs(this.monitorId, args)
  }

  async countDescendants(
    rows: RustProcessRow[],
    roots: number[],
    skip?: number[]
  ): Promise<Map<number, number>> {
    const raw = await this.client.growthCountDescendants(rows, roots, skip)
    const map = new Map<number, number>()
    for (const [key, value] of Object.entries(raw)) {
      map.set(Number(key), value)
    }
    return map
  }

  async dispose(): Promise<void> {
    if (!this.initialized) {
      return
    }
    this.initialized = false
    await this.client.growthDestroy(this.monitorId)
  }
}
