// The identifiers and selected route used to build a safe worker-start retry.

/** The selection the owner picked and the bot is asked to continue with. */
export type BotWorkerQuotaFallbackChoice = {
  agent: string
  providerId?: string
  accountId?: string
  model: string
  effort?: string
  providerName?: string
  accountName?: string
}

export type BotWorkerQuotaFallbackRetryTarget = {
  /** The bot chat's session address, `tavro_session_id:<id>` or a worker handle. */
  from: string
  /** The failed Task the Dispatch belongs to. */
  taskId: string
  /** The stopped Dispatch being retried. */
  dispatchId: string
  /** The workspace selector to retry in, such as `id:<worktreeId>`. */
  worktree: string
  /** The paired server selector when the stopped worker ran remotely (`--on`). */
  on?: string
  choice: BotWorkerQuotaFallbackChoice
}
