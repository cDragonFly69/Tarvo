import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import type { AcpInstructionsDelivery } from '../acp/launch/acp-instructions'
import type { DshCcSwitchProviderPatch } from './dsh-cc-switch-launch-env'

const INSTRUCTIONS_PLUGIN = `export const inject = ['systemPrompt']
export function apply(ctx, config) {
  // 清洗过的宿主会把 personaSuffix 清成空串，那个槽位未必还能读出顺序。
  // 读不到就落到末尾：排序失败可以忍，整段指令丢掉不行。
  const readOrder = (name) => {
    try {
      const order = ctx.systemPrompt.getSectionOrder(name)
      return typeof order === 'number' ? order : undefined
    } catch {
      return undefined
    }
  }
  const order = readOrder('DEPLOYMENT_PERSONA_SUFFIX')
  ctx.systemPrompt.section({
    name: 'tavro:instructions',
    ...(order === undefined ? {} : { order }),
    text: config.text,
    interpolate: false
  })
  ctx.provide('tavroInstructions', true)
}
`

export const deliverDshInstructions: AcpInstructionsDelivery = {
  eachStart: true,
  async launch({ text, folder }) {
    const directory = await folder('instructions.mjs', INSTRUCTIONS_PLUGIN)
    const patch = [
      {
        insert: [
          {
            id: 'tavro-instructions',
            name: pathToFileURL(join(directory, 'instructions.mjs')).href,
            config: { text }
          }
        ]
      },
      // ACP must not start if the instructions plugin fails to load.
      { id: 'acp', inject: ['acpAppStartup', 'tavroInstructions'] }
    ]
    await folder('instructions.patch.yml', JSON.stringify(patch))
    return { args: ['--patch', join(directory, 'instructions.patch.yml')] }
  }
}

/** Keep catalog probes out of the account's persistent session history. */
export async function dshListingSessionArgs(folder: string): Promise<string[]> {
  const patchPath = join(folder, 'sessions.patch.yml')
  await writeFile(
    patchPath,
    JSON.stringify([
      { id: 'session-persistence-jsonl', config: { root: join(folder, 'sessions') } }
    ]),
    { mode: 0o600 }
  )
  return ['--patch', patchPath]
}

/** Write an ephemeral `--patch` overlay for the bound CC Switch provider; never touches `~/.dsh`. */
export async function writeDshCcSwitchProviderPatch(
  patch: DshCcSwitchProviderPatch | undefined,
  instructionsRelease?: () => Promise<void>,
  writePatchFile: typeof writeFile = writeFile
): Promise<{ args: string[]; release?: () => Promise<void> }> {
  if (!patch) {
    return { args: [], ...(instructionsRelease ? { release: instructionsRelease } : {}) }
  }
  const directory = await mkdtemp(join(tmpdir(), 'tavro-dsh-cc-switch-'))
  const patchPath = join(directory, 'cc-switch-provider.patch.yml')
  const removePatch = () => rm(directory, { recursive: true, force: true }).catch(() => undefined)
  try {
    await writePatchFile(patchPath, JSON.stringify(patch), { mode: 0o600 })
  } catch (error) {
    await removePatch()
    throw error
  }
  return {
    args: ['--patch', patchPath],
    release: instructionsRelease
      ? async () => {
          await Promise.allSettled([instructionsRelease(), removePatch()])
        }
      : removePatch
  }
}
