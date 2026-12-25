import { z } from 'zod'
import { lazyZodSchema } from '../../../shared/schema/lazy-zod-schema'
import {
  sameDshModelId,
  toDshTupleModelId
} from '../../../shared/agent-session/options/dsh-model-id'
import type { ToolCallUpdate } from '../generated/acp-protocol.generated'
import type { AcpCompactionReply, AcpDialect, AcpListedChatModel } from './acp-dialect'

const optionalText = lazyZodSchema(() => z.string().optional())
const dshCommandFieldsSchema = lazyZodSchema(() =>
  z.looseObject({
    command: optionalText,
    cmd: optionalText,
    command_line: optionalText,
    cwd: optionalText,
    working_dir: optionalText,
    workdir: optionalText,
    stdout: optionalText,
    output: optionalText,
    combined_output: optionalText,
    exitCode: z.number().int().safe().optional(),
    exit_code: z.number().int().safe().optional()
  })
)

function normalizeDshToolUpdate(update: ToolCallUpdate): ToolCallUpdate {
  const input = dshCommandFieldsSchema.safeParse(update.rawInput).data
  const output = dshCommandFieldsSchema.safeParse(update.rawOutput).data
  const command = input?.command ?? input?.cmd ?? input?.command_line
  const cwd = input?.cwd ?? input?.working_dir ?? input?.workdir
  const stdout = output?.stdout ?? output?.combined_output ?? output?.output
  const exitCode = output?.exitCode ?? output?.exit_code
  return {
    ...update,
    ...(input && command !== undefined
      ? { rawInput: { ...input, command, ...(cwd === undefined ? {} : { cwd }) } }
      : {}),
    ...(output && (stdout !== undefined || exitCode !== undefined)
      ? {
          rawOutput: {
            ...output,
            ...(stdout === undefined ? {} : { stdout }),
            ...(exitCode === undefined ? {} : { exitCode })
          }
        }
      : {})
  }
}

function dshCompactionReply(text: string): AcpCompactionReply {
  const reply = text.trim()
  if (/^conversation compacted\b/i.test(reply) || /^compacted\b/i.test(reply)) {
    return { outcome: 'success' }
  }
  if (/^nothing to compact\b/i.test(reply)) {
    return { outcome: 'skipped', detail: reply }
  }
  if (/^compaction cancelled\b/i.test(reply)) {
    return { outcome: 'cancelled' }
  }
  return { outcome: 'unknown' }
}

function dshUnlistedChatModel(value: string, listed: readonly string[]): AcpListedChatModel | null {
  const tuple = toDshTupleModelId(value)
  if (tuple && listed.includes(tuple)) {
    return { model: tuple }
  }
  const matched = listed.find((entry) => sameDshModelId(entry, value))
  return matched ? { model: matched } : null
}

/** DeepSeek Harness (`dsh --profile acp`) dialect; strictly bound to the `dsh` runtime. */
export const DSH_ACP_DIALECT: AcpDialect = {
  normalizeToolUpdate: normalizeDshToolUpdate,
  compactionReply: dshCompactionReply,
  unlistedChatModel: dshUnlistedChatModel,
  // Keep shell invocations under the stable `execute` tool name rather than the full command line.
  toolName: (update) => (update.kind === 'execute' ? 'execute' : undefined)
}
