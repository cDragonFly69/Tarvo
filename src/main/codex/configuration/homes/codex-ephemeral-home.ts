// Isolated temporary CODEX_HOME for internal/background Codex invocations when native
// ephemeral mode is unavailable: reuses only read-only auth.json and config.toml so nothing
// is ever persisted into the user's ~/.codex/sessions/ or state database.

import { chmod, copyFile, mkdtemp, rm, stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const READ_ONLY_CODEX_FILES = ['auth.json', 'config.toml'] as const

export type IsolatedCodexHome = {
  path: string
  cleanup: () => Promise<void>
}

export async function createIsolatedCodexHome(
  sourceCodexHome: string | null | undefined,
  prefix = 'tavro-codex-ephemeral-'
): Promise<IsolatedCodexHome> {
  const dir = await mkdtemp(join(tmpdir(), prefix))
  try {
    if (sourceCodexHome) {
      for (const file of READ_ONLY_CODEX_FILES) {
        const src = join(sourceCodexHome, file)
        const exists = await stat(src)
          .then((info) => info.isFile())
          .catch(() => false)
        if (!exists) {
          continue
        }
        const dest = join(dir, file)
        await copyFile(src, dest)
        // Restrict auth.json permissions and mark copied config files read-only where supported.
        await chmod(dest, file === 'auth.json' ? 0o400 : 0o444).catch(() => {})
      }
    }
  } catch (error) {
    await rm(dir, { recursive: true, force: true }).catch(() => {})
    throw error
  }
  let cleaned = false
  return {
    path: dir,
    cleanup: async () => {
      if (cleaned) {
        return
      }
      cleaned = true
      await rm(dir, { recursive: true, force: true }).catch(() => {})
    }
  }
}
