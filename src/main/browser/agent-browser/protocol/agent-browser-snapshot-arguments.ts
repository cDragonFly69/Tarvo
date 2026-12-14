import type { BrowserSnapshotOptions } from '../../../../shared/rpc-contract/browser/browser-observation-params'
import { rustBuildSnapshotArgs } from '../../rust-browser-policy-client'

export function agentBrowserSnapshotArgs(options: BrowserSnapshotOptions): string[] {
  return rustBuildSnapshotArgs(options)
}
