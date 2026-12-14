// The servers approved plugins add, kept in the host's list as entries marked with their plugin, so
// Tavro's sign-in, the relay and every launch treat them as any other server. The user's switches on
// one stay across plugin updates, and a sync that changes nothing writes nothing.
import { stat } from 'node:fs/promises'
import type { BotToolServer } from '../../shared/bot-tools'
import type { BotToolNewCredential } from '../bots/bot-tools-file'
import { botToolsPath } from '../bots/bot-tools-path'
import { sortAddedBotTool } from '../bots/tool-oauth/bot-tool-owned-sign-in'
import {
  findPluginMcpServersNeedingSortViaRust,
  planPluginMcpSyncViaRust,
  type RustSortedPluginServer
} from '../plugins/artifacts/rust-manifest-mcp-client'
import { changeHostEntries, readHostEntries } from './mcp-host-list'
import { mcpHostListFolder } from './mcp-host-list-folder'

/** One server an approved plugin adds; `server.name` is the plugin's own name for it. */
export type PluginMcpServer = { pluginKey: string; pluginName: string; server: BotToolServer }

/**
 * What the host's plugins add now. `held`: plugins still installed and enabled whose update waits
 * for review; their entries stay as the user approved them, switches and sign-in included.
 */
export type PluginMcpServers = {
  declared: readonly PluginMcpServer[]
  held: ReadonlySet<string>
}

type Sorted = {
  server: BotToolServer
  signIn?: ReadonlyMap<string, BotToolNewCredential>
  unsorted: boolean
}

const keyOf = (pluginKey: string, server: string): string => JSON.stringify([pluginKey, server])
const itemKey = (item: PluginMcpServer): string => keyOf(item.pluginKey, item.server.name)

/** As add sorts an address: Tavro signs in to one that asks for it. One it can't reach stays plain
 *  for now and is sorted again by the next sync. */
async function sortServer(server: BotToolServer, signal?: AbortSignal): Promise<Sorted> {
  const sorted = await sortAddedBotTool(server, signal)
  if ('failure' in sorted) {
    return { server, unsorted: sorted.failure === 'unavailable' }
  }
  return { ...sorted, unsorted: false }
}

/** The list file's identity, so an edit by anything else (another process, a restore) shows. */
async function hostListFileStamp(folder: string): Promise<string> {
  const file = await stat(botToolsPath(folder), { bigint: true }).catch(() => null)
  return file ? `${file.ino}:${file.size}:${file.mtimeNs}:${file.ctimeNs}` : 'absent'
}

/** What a sync of `plugins` into `folder` depends on, read before the sync: equal versions sync to
 *  the same entries. A sync's own write changes the stamp, so the next one checks once more. */
export async function pluginMcpServersVersion(
  plugins: PluginMcpServers,
  folder = mcpHostListFolder()
): Promise<string> {
  return JSON.stringify([
    folder,
    await hostListFileStamp(folder),
    plugins.declared,
    [...plugins.held].sort()
  ])
}

/** `settled`: the list matches `plugins` and every address is sorted, so the same plugins need no
 *  sync again. False when aborted or when an address couldn't be reached and waits for a retry. */
export type PluginMcpServerSyncResult = { wrote: boolean; settled: boolean }

const MAX_SYNC_RETRIES = 4

function isStaleToolsError(error: unknown): boolean {
  return error instanceof Error && error.message.includes('Tools changed since this editor opened')
}

/**
 * Makes the host's plugin entries match `plugins`: adds new ones, replaces a changed definition
 * (keeping the entry's id, name and switches), leaves held plugins' entries alone and removes the
 * rest; nothing once `signal` aborts before the write.
 */
export async function syncPluginMcpServers(
  plugins: PluginMcpServers,
  { signal }: { signal?: AbortSignal } = {},
  folder = mcpHostListFolder()
): Promise<PluginMcpServerSyncResult> {
  const initial = await readHostEntries(folder)
  const needingSortKeys = new Set(
    await findPluginMcpServersNeedingSortViaRust(initial.entries, plugins.declared, signal)
  )
  // Sorting asks the address over the network, so it runs before the write, not inside it.
  const sorted = new Map(
    await Promise.all(
      plugins.declared
        .filter((item) => needingSortKeys.has(itemKey(item)))
        .map(async (item) => [itemKey(item), await sortServer(item.server, signal)] as const)
    )
  )
  const sortedForRust: Record<string, RustSortedPluginServer> = {}
  for (const [key, value] of sorted) {
    sortedForRust[key] = {
      server: value.server,
      unsorted: value.unsorted,
      signInCredentialIds: value.signIn ? [...value.signIn.keys()] : []
    }
  }
  const held = [...plugins.held]

  for (let attempt = 0; attempt < MAX_SYNC_RETRIES; attempt += 1) {
    if (signal?.aborted) {
      return { wrote: false, settled: false }
    }
    const current = attempt === 0 ? initial : await readHostEntries(folder)
    const plan = await planPluginMcpSyncViaRust(
      {
        currentEntries: current.entries,
        declared: plugins.declared,
        held,
        sorted: sortedForRust
      },
      signal
    )
    if (signal?.aborted) {
      return { wrote: false, settled: false }
    }
    if (!plan.changed) {
      return { wrote: false, settled: plan.settled }
    }
    const credentials = new Map<string, BotToolNewCredential>()
    for (const ref of plan.selectedCredentials) {
      const credential = sorted.get(ref.itemKey)?.signIn?.get(ref.credentialId)
      if (credential) {
        credentials.set(ref.credentialId, credential)
      }
    }
    try {
      await changeHostEntries(folder, () => plan.nextEntries, {
        expectedVersion: current.getVersion(),
        credentials
      })
      return { wrote: true, settled: plan.settled }
    } catch (error) {
      if (isStaleToolsError(error) && attempt + 1 < MAX_SYNC_RETRIES) {
        continue
      }
      throw error
    }
  }
  return { wrote: false, settled: false }
}
