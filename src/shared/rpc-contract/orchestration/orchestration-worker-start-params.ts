import { z } from 'zod'
import { lazyZodSchema } from '../../schema/lazy-zod-schema'
import { isCcSwitchProviderId } from '../../cc-switch/cc-switch-types'
import { OptionalFiniteNumber, OptionalString, requiredString } from '../rpc-param-primitives'
import { CrossStoreParentRefSchema } from '../workspaces/cross-store-parent-params'

export const OptionalWorkerProviderId = lazyZodSchema(() =>
  z
    .string()
    .min(1)
    .max(512)
    .refine(
      (value) => value === value.trim() && isCcSwitchProviderId(value),
      'Invalid CC Switch provider id.'
    )
    .optional()
)

export const OptionalWorkerAccountId = lazyZodSchema(() =>
  z
    .string()
    .min(1)
    .max(128)
    .refine((value) => /^[A-Za-z0-9_-]+$/.test(value), 'Invalid account id.')
    .optional()
)

export const OptionalWorkerLaunchPreference = lazyZodSchema(() =>
  z
    .string()
    .min(1)
    .max(512)
    .refine((value) => value === value.trim(), 'Surrounding whitespace is invalid')
    .optional()
)

export const WorkerStartParams = lazyZodSchema(() =>
  z
    .object({
      task: OptionalString,
      spec: OptionalString,
      taskTitle: OptionalString,
      deps: OptionalString,
      parent: OptionalString,
      on: OptionalString,
      run: OptionalString,
      from: requiredString('Missing --from'),
      worktree: OptionalString,
      name: OptionalString,
      repo: OptionalString,
      baseBranch: OptionalString,
      displayName: OptionalString,
      comment: OptionalString,
      setup: z.enum(['run', 'skip', 'inherit']).optional(),
      terminal: OptionalString,
      agent: OptionalString,
      model: OptionalWorkerLaunchPreference,
      effort: OptionalWorkerLaunchPreference,
      /** CC Switch provider id (or `account:` / `antigravity-account:` account id) for a structured chat worker. */
      providerId: OptionalWorkerProviderId,
      /** The subscription/gateway account id, checked against `providerId` when given. */
      accountId: OptionalWorkerAccountId,
      retryOf: OptionalString,
      /** Explicit old worker to supersede; its session is stopped and linked to this start. */
      supersede: OptionalString,
      /** Alias of `supersede`, matching the CLI flag `--handover-from`. */
      handoverFrom: OptionalString,
      reuseRoute: z
        .string()
        .regex(/^ctx_[\w-]{1,128}$/)
        .optional(),
      timeoutMs: OptionalFiniteNumber,
      devMode: z.boolean().optional(),
      /** What the creator started this worker for (`bot-item:<uid>`), checked by its owner before the
       *  start and kept on the Dispatch; opaque to orchestration. */
      origin: OptionalString,
      /** The question this worker is started to answer (`--for <message id>`), linked when the caller
       *  took it or reads the mailbox it sits in; otherwise the start goes ahead unlinked. */
      forQuestion: OptionalString,
      /** Only from the paired Tavro coordinating this Run: its own ID for the Task this start creates or reopens. */
      adoptTaskId: OptionalString,
      /** Only from the paired Tavro coordinating this Run: its own workspace, the parent of a new-child here. */
      crossStoreParent: CrossStoreParentRefSchema.optional(),
      /** Only from the paired Tavro coordinating this Run: the start is in a chat lineage there, so it and
       *  the workers it starts start as chats here too. */
      chatLineage: z.literal(true).optional()
    })
    .superRefine((params, ctx) => {
      if (
        params.reuseRoute &&
        [
          params.on,
          params.agent,
          params.terminal,
          params.model,
          params.effort,
          params.retryOf,
          params.supersede,
          params.handoverFrom
        ].some((value) => value !== undefined)
      ) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['reuseRoute'],
          message:
            '--reuse-route needs a new local chat without --agent, --terminal, --model, --effort or --retry-of.'
        })
      }
      if (!params.task && !params.spec) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['task'],
          message: 'Missing --task or --spec'
        })
      }
      if (params.task && params.spec) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['spec'],
          message: '--task and --spec are mutually exclusive'
        })
      }
      // spec creates a new Task, so retryOf cannot refer to a prior Dispatch for it.
      if (params.retryOf && params.spec) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['retryOf'],
          message:
            '--retry-of needs --task <task_id> naming the failed Task; --spec creates a new one'
        })
      }
      if (params.supersede && params.handoverFrom && params.supersede !== params.handoverFrom) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['handoverFrom'],
          message: '--supersede and --handover-from must name the same Dispatch when both are given'
        })
      }
      if (
        params.retryOf &&
        (params.supersede ?? params.handoverFrom) &&
        params.retryOf !== (params.supersede ?? params.handoverFrom)
      ) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['supersede'],
          message: '--supersede must match --retry-of when both are given'
        })
      }
      if (params.accountId && !params.providerId) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['accountId'],
          message: '--account-id requires --provider-id'
        })
      }
      if (params.providerId && !params.model) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['providerId'],
          message: '--provider-id requires --model'
        })
      }
    })
)
