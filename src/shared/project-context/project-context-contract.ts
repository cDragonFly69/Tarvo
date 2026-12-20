import { z } from 'zod'
import { lazyZodSchema } from '../schema/lazy-zod-schema'

export const PROJECT_CONTEXT_MAX_SUMMARY = 600
export const PROJECT_CONTEXT_MAX_ENTRIES = 4000
export const PROJECT_CONTEXT_PACKET_CHARS = 12_000

export const PROJECT_CONTEXT_EVIDENCE = {
  user: 'Explicitly stated by the user; not a claim of implementation.',
  reviewed: 'Confirmed by the user in Project context.',
  statement: 'A statement awaiting verification; not an established result.',
  diff: 'The journal recorded a code diff. This does not establish correctness or a passing test.',
  exit: 'The tool recorded a process exit code; inspect the source for test coverage.',
  noExit: 'No authoritative process exit code was recorded.'
} as const

const Id = lazyZodSchema(() => z.string().min(1).max(4096))
export const ProjectContextKindSchema = lazyZodSchema(() =>
  z.enum(['requirement', 'constraint', 'assignment', 'change', 'test', 'hypothesis'])
)
export const ProjectContextSourceSchema = lazyZodSchema(() =>
  z.object({
    sessionId: Id,
    sessionName: z.string().max(512),
    agent: Id,
    workspaceId: Id,
    worktreePath: Id,
    branch: z.string().max(512),
    head: z.string().max(512),
    itemId: Id,
    itemRevision: z.number().int().nonnegative(),
    actor: z.enum(['user', 'agent', 'tool']),
    observedAt: z.number().nonnegative(),
    digest: z.string().max(128).optional(),
    paths: z.array(Id).max(100).optional()
  })
)
export const ProjectContextReceiptSchema = lazyZodSchema(() =>
  z.object({
    sessionId: Id,
    sessionName: z.string().max(512),
    agent: Id,
    revision: z.number().int().positive(),
    receivedAt: z.number().nonnegative()
  })
)
export const ProjectContextEntrySchema = lazyZodSchema(() =>
  z.object({
    id: Id,
    revision: z.number().int().positive(),
    kind: ProjectContextKindSchema,
    summary: z.string().min(1).max(PROJECT_CONTEXT_MAX_SUMMARY),
    status: z.enum(['confirmed', 'verified', 'pending']),
    evidence: z.string().max(300),
    source: ProjectContextSourceSchema,
    excluded: z.boolean(),
    updatedAt: z.number().nonnegative(),
    reviewedAt: z.number().nonnegative().optional(),
    receipts: z.array(ProjectContextReceiptSchema).max(128)
  })
)
export const ProjectContextScopeSchema = lazyZodSchema(() =>
  z.object({
    projectId: Id,
    repoId: Id,
    name: z.string().max(512),
    hostId: Id,
    wslDistro: z.string().max(512).nullable()
  })
)
export const ProjectContextSnapshotSchema = lazyZodSchema(() =>
  z.object({
    scope: ProjectContextScopeSchema,
    revision: z.number().int().nonnegative(),
    enabled: z.boolean(),
    entries: z.array(ProjectContextEntrySchema).max(PROJECT_CONTEXT_MAX_ENTRIES)
  })
)

export type ProjectContextKind = z.infer<typeof ProjectContextKindSchema>
export type ProjectContextSource = z.infer<typeof ProjectContextSourceSchema>
export type ProjectContextEntry = z.infer<typeof ProjectContextEntrySchema>
export type ProjectContextScope = z.infer<typeof ProjectContextScopeSchema>
export type ProjectContextSnapshot = z.infer<typeof ProjectContextSnapshotSchema>

export function projectContextScopeKey(scope: ProjectContextScope): string {
  return JSON.stringify([scope.projectId, scope.hostId, scope.wslDistro])
}

export const ProjectContextTargetParams = lazyZodSchema(() =>
  z
    .object({
      repoId: Id,
      at: z.literal('local').default('local')
    })
    .strict()
)
export const ProjectContextEnabledParams = lazyZodSchema(() =>
  ProjectContextTargetParams.extend({
    enabled: z.boolean(),
    expectedRevision: z.number().int().nonnegative()
  }).strict()
)
export const ProjectContextEntryParams = lazyZodSchema(() =>
  ProjectContextTargetParams.extend({ entryId: Id }).strict()
)
export const ProjectContextReviewParams = lazyZodSchema(() =>
  ProjectContextEntryParams.extend({
    expectedRevision: z.number().int().positive(),
    action: z.enum(['exclude', 'include', 'confirm'])
  }).strict()
)
