import type {
  AutomaticWorkRunMarker,
  BootIdentity
} from '../../../shared/terminal/pty/admission/automatic-work-run-marker'
import type { AutomaticWorkMode } from '../../../shared/terminal/pty/admission/spawn-admission-contract'
import type {
  SelfInitiatedTreeKill,
  SelfInitiatedTreeKillScope
} from '../../crash-reporting/process-exits/self-initiated-tree-kill-log'
import type {
  RustAdmissionClient,
  RustSelfInitiatedTreeKillDetails,
  RustTreeKillRecordMeta
} from '../../rust-runtime/rust-admission-client'

export class RustSelfInitiatedTreeKillLog {
  private initialized = false

  constructor(
    private readonly client: RustAdmissionClient,
    private readonly logId: string
  ) {}

  private async ensureCreated(): Promise<void> {
    if (this.initialized) {
      return
    }
    await this.client.treeKillCreate(this.logId)
    this.initialized = true
  }

  async record(entry: {
    pid: number
    site: string
    scope: SelfInitiatedTreeKillScope
    at?: number
  }): Promise<RustTreeKillRecordMeta> {
    await this.ensureCreated()
    return this.client.treeKillRecord(this.logId, entry)
  }

  async find(at: number): Promise<SelfInitiatedTreeKill[]> {
    await this.ensureCreated()
    return this.client.treeKillFind(this.logId, at)
  }

  async details(goneAt: number): Promise<RustSelfInitiatedTreeKillDetails> {
    await this.ensureCreated()
    return this.client.treeKillDetails(this.logId, goneAt)
  }

  async dispose(): Promise<void> {
    if (!this.initialized) {
      return
    }
    this.initialized = false
    await this.client.treeKillDestroy(this.logId)
  }
}

export class RustAutomaticWorkMarker {
  constructor(private readonly client: RustAdmissionClient) {}

  markerPathFor(pidRecordPath: string): Promise<string> {
    return this.client.markerPathFor(pidRecordPath)
  }

  readBootIdentity(nowMs = Date.now()): Promise<BootIdentity> {
    return this.client.markerReadBootIdentity(nowMs)
  }

  decideStartup(
    previous: AutomaticWorkRunMarker | null,
    current: BootIdentity,
    nowMs = Date.now()
  ): Promise<AutomaticWorkMode> {
    return this.client.markerDecideStartup(previous, current, nowMs)
  }

  parse(raw: string): Promise<AutomaticWorkRunMarker | null> {
    return this.client.markerParse(raw)
  }

  writeAtomic(path: string, marker: AutomaticWorkRunMarker): Promise<void> {
    return this.client.markerWriteAtomic(path, marker)
  }
}
