import {
  transferBudgetRecordViaRust,
  transferBudgetReleaseViaRust
} from '../config/rust-remote-ssh-files-bridge'

class DirectoryTransferCapacityError extends Error {
  readonly code = 'directory_transfer_capacity'
  constructor(
    message = 'Folder transfer plan is too large to retain safely. Transfer smaller folders separately.'
  ) {
    super(message)
    this.name = 'DirectoryTransferCapacityError'
  }
}

export class DirectoryTransferBudget {
  private retainedBytes = 0
  private entries = 0

  record(paths: readonly string[], depth: number): number {
    const result = transferBudgetRecordViaRust(
      { retainedBytes: this.retainedBytes, entries: this.entries },
      paths,
      depth
    )
    if (!result.ok || result.bytes === undefined) {
      throw new DirectoryTransferCapacityError(result.error)
    }
    this.retainedBytes = result.state.retainedBytes
    this.entries = result.state.entries
    return result.bytes
  }

  release(bytes: number, entries: number): void {
    const next = transferBudgetReleaseViaRust(
      { retainedBytes: this.retainedBytes, entries: this.entries },
      bytes,
      entries
    )
    this.retainedBytes = next.retainedBytes
    this.entries = next.entries
  }
}
