import type { OrchestrationDb } from '../orchestration-db'

/** The handover a superseded worker records about its replacement. */
export function migrateV53(this: OrchestrationDb, current: number): void {
  if (current >= 53) {
    return
  }
  if (!this.hasColumn('worker_dispatches', 'handover_json')) {
    this.db.exec('ALTER TABLE worker_dispatches ADD COLUMN handover_json TEXT')
  }
}
