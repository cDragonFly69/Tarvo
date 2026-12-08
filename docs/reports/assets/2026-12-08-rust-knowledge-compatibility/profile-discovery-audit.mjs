import { createHash } from 'node:crypto'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { dirname } from 'node:path'
import { collectImportGraph } from '../../../../config/scripts/static-analysis/process-boundaries/main-blocking-import-graph.mjs'
import { countSyncFsCalls } from '../../../../config/scripts/static-analysis/ratchets/runtime-lifecycle/check-main-sync-fs-ratchet.mjs'
import { collectMainBlockingHelperUses } from '../../../../config/scripts/static-analysis/ratchets/runtime-lifecycle/check-main-blocking-helper-ratchet.mjs'

const entries = [
  'src/main/tavro-profiles/profile-index-store.ts',
  'src/main/persistence/profile-state/offline-access/profile-state-active-location.ts',
  'src/main/persistence/profile-state/offline-access/profile-state-offline-settings.ts',
  'src/main/persistence/profile-state/recovery/profile-state-recovery-required.ts',
  'src/main/persistence/profile-state/recovery/profile-state-recovery-command.ts',
  'src/main/persistence/profile-state/startup/profile-state-startup-recovery-dialog.ts',
  'src/main/tavrod/profile-state/serve-profile-ssh-targets.ts',
  'src/main/persistence/profile-state/legacy-json/profile-state-legacy-path-migration.ts',
  'src/main/persistence/profile-state/legacy-json/profile-state-migration-steps.ts',
  'src/main/tavro-profiles/storage/profile-legacy-state-import.ts'
]

const output = process.argv[2]
if (!output) {
  throw new Error('Usage: node profile-discovery-audit.mjs <output.json> (from repository root)')
}
const graph = await collectImportGraph(process.cwd(), entries)
const sources = new Map(
  await Promise.all(
    [...graph.keys()]
      .filter((file) => file.startsWith('src/'))
      .map(async (file) => [file, await readFile(file, 'utf8')])
  )
)
const uses = await collectMainBlockingHelperUses(process.cwd(), 2, sources)
async function baseline(file) {
  const text = await readFile(file, 'utf8')
  return new Map(
    text.split('\n').flatMap((line) => {
      const match = /^(\d+)\s+(\S+)/.exec(line)
      return match ? [[match[2], Number(match[1])]] : []
    })
  )
}
const syncBaseline = await baseline('config/main-sync-fs-baseline.txt')
const helperBaseline = await baseline('config/main-blocking-helper-baseline.txt')
const results = entries.map((file) => ({
  file,
  sourceSha256: createHash('sha256').update(sources.get(file)).digest('hex'),
  sync: countSyncFsCalls(file, sources.get(file)),
  syncBaseline: syncBaseline.get(file) ?? 0,
  helpers: uses.get(file)?.count ?? 0,
  helperBaseline: helperBaseline.get(file) ?? 0,
  reaches: uses.get(file)?.reaches ?? []
}))
await mkdir(dirname(output), { recursive: true })
await writeFile(
  output,
  `${JSON.stringify(
    {
      scope:
        'Ten profile source entries and imported sources only. No baseline writes; not a full gate. Raw counts do not reclassify worker-only callers.',
      moduleCount: sources.size,
      results
    },
    null,
    2
  )}\n`
)
console.log(
  JSON.stringify(
    results.map(({ file, sync, syncBaseline, helpers, helperBaseline }) => ({
      file,
      sync,
      syncBaseline,
      helpers,
      helperBaseline
    })),
    null,
    2
  )
)
