import { createHash } from 'node:crypto'
import { mkdtemp, mkdir, readFile, writeFile } from 'node:fs/promises'
import { homedir, tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { parseArgs } from 'node:util'
import {
  listCcSwitchProviders,
  resolveCcSwitchCliProvider
} from '../../../../src/main/cc-switch/cc-switch-provider.ts'
import { makeQualityCase, scoreQualityCase } from './context-quality-cases.mts'
import { runNativeTurn, type RuntimeStage } from './context-quality-runtime.mts'

const { values } = parseArgs({
  options: {
    client: { type: 'string' },
    binary: { type: 'string' },
    output: { type: 'string' },
    provider: { type: 'string', default: 'xsj-1000' },
    model: { type: 'string', default: 'gpt-6-astra' },
    efforts: { type: 'string', default: 'xhigh,max,ultra' },
    cases: { type: 'string', default: 'dispatch,retry' },
    'archive-chars': { type: 'string', default: '12000' },
    'auto-limit': { type: 'string', default: '20000' },
    catalog: { type: 'string', default: join(homedir(), '.codex', 'cc-switch-model-catalog.json') },
    'self-check': { type: 'boolean', default: false },
    'seed-state': { type: 'string' }
  }
})
if (values['self-check']) {
  for (const id of ['dispatch', 'retry', 'late-recall']) {
    const fixture = makeQualityCase(id)
    const good = scoreQualityCase(
      fixture,
      JSON.stringify({ facts: fixture.facts, code: fixture.referenceCode })
    )
    const bad = scoreQualityCase(fixture, JSON.stringify({ facts: {}, code: '()=>null' }))
    const mutating = scoreQualityCase(
      fixture,
      JSON.stringify({
        facts: fixture.facts,
        code: `(...args) => { const result = (${fixture.referenceCode})(...args); if (Array.isArray(args[0])) args[0].push(null); else args[0].attempt = 99; return result; }`
      })
    )
    if (
      good.passed !== 25 ||
      bad.passed >= 12 ||
      mutating.passed !== 24 ||
      scoreQualityCase(fixture, 'null').passed !== 0
    ) {
      throw new Error(`Scoring self-check failed: ${id}`)
    }
    console.log(
      JSON.stringify({
        case: id,
        reference: good.passed,
        total: good.total,
        negativeControl: bad.passed,
        mutationControl: mutating.passed
      })
    )
  }
  process.exit(0)
}
if (
  !values.binary ||
  !values.output ||
  !['tavro-runtime', 'desktop-runtime'].includes(values.client ?? '')
) {
  throw new Error(
    'Required: --client tavro-runtime|desktop-runtime --binary /absolute/codex --output result.json'
  )
}
const output = resolve(values.output)
type Seed = {
  case: string
  effort: string
  packetSha256: string
  packetChars: number
  stage: RuntimeStage
}
type SeedState = Omit<Seed, 'packetChars'> & { root: string }
const seedState: SeedState | undefined = values['seed-state']
  ? JSON.parse(await readFile(values['seed-state'], 'utf8'))
  : undefined
if (seedState && !resolve(seedState.root).startsWith(join(tmpdir(), 'tavro-context-quality-'))) {
  throw new Error('Seed state must belong to an isolated experiment directory')
}
const root = seedState?.root ?? (await mkdtemp(join(tmpdir(), 'tavro-context-quality-')))
const taskHome = join(root, 'runtime')
const cwd = join(root, 'workspace')
await mkdir(taskHome, { recursive: true })
await mkdir(cwd, { recursive: true })
await mkdir(dirname(output), { recursive: true })
const provider = listCcSwitchProviders('codex').find((p) => p.name === values.provider)
if (!provider) {
  throw new Error('Requested CC Switch provider does not exist')
}
const route = resolveCcSwitchCliProvider({
  app: 'codex',
  providerId: provider.id,
  model: values.model!
})
if (route.authentication !== 'api') {
  throw new Error('Expected the requested API provider')
}
const efforts = values.efforts!.split(',')
if (efforts.some((e) => !route.reasoningLevels.includes(e))) {
  throw new Error('Requested reasoning effort is not in the provider catalog')
}
const archiveChars = Number(values['archive-chars'])
const autoLimit = Number(values['auto-limit'])
if (
  !Number.isInteger(archiveChars) ||
  archiveChars < 100 ||
  archiveChars > 100000 ||
  !Number.isInteger(autoLimit) ||
  autoLimit < 1000
) {
  throw new Error('Invalid experiment size')
}
const catalog: {
  models: {
    slug: string
    context_window: number
    effective_context_window_percent: number
    auto_compact_token_limit: number
  }[]
} = JSON.parse(await readFile(values.catalog!, 'utf8'))
const model = catalog.models.find((m) => m.slug === values.model)
if (!model) {
  throw new Error('Requested model is absent from the runtime catalog')
}
const env: NodeJS.ProcessEnv = {
  ...process.env,
  CODEX_HOME: taskHome,
  TAVRO_CONTEXT_QUALITY_KEY: route.key,
  TAVRO_BACKGROUND_LAUNCH: '1'
}
for (const key of Object.keys(env)) {
  if (
    key.startsWith('CODEX_') &&
    !['CODEX_HOME', 'CODEX_SANDBOX', 'CODEX_SANDBOX_NETWORK_DISABLED'].includes(key)
  ) {
    delete env[key]
  }
}
delete env.OPENAI_API_KEY
delete env.OPENAI_BASE_URL
const config = [
  'model_provider="custom"',
  `model_providers.custom={name="custom",base_url=${JSON.stringify(route.baseURL)},wire_api="responses",env_key="TAVRO_CONTEXT_QUALITY_KEY",requires_openai_auth=false}`,
  `model=${JSON.stringify(values.model)}`,
  `model_catalog_json=${JSON.stringify(resolve(values.catalog!))}`,
  'web_search="disabled"',
  'features.multi_agent=false',
  'features.plugins=false',
  'approval_policy="never"',
  'sandbox_mode="read-only"'
]
const runtime = {
  binary: values.binary,
  taskHome,
  cwd,
  env,
  config,
  redact: (text: string) => text.replaceAll(route.key, '[REDACTED]')
}
type Run = {
  case: string
  effort: string
  mode: string
  stage: RuntimeStage
  score: ReturnType<typeof scoreQualityCase>
  valid: boolean
}
const seeds: Seed[] = []
const runs: Run[] = []
const errors: string[] = []
const results = {
  schemaVersion: 2,
  client: values.client,
  binary: values.binary,
  provider: values.provider,
  model: values.model,
  efforts,
  archiveChars,
  autoLimit,
  startedAt: new Date().toISOString(),
  finishedAt: '',
  root,
  scope:
    'Official native CLI exec entry points for the binaries used by both apps; Tavro client access was separately rejected. This is not an App UI comparison.',
  catalog: {
    sha256: createHash('sha256').update(JSON.stringify(model)).digest('hex'),
    contextWindow: model.context_window,
    effectivePercent: model.effective_context_window_percent,
    defaultAutoCompactLimit: model.auto_compact_token_limit
  },
  seeds,
  runs,
  errors
}
const save = () => writeFile(output, `${JSON.stringify(results, null, 2)}\n`)
await save()
try {
  for (const effort of efforts) {
    for (const caseId of values.cases!.split(',')) {
      const testCase = makeQualityCase(caseId, archiveChars)
      for (let i = 0; i < testCase.packets.length; i += 1) {
        await writeFile(join(cwd, `packet-${i}.txt`), testCase.packets[i]!)
      }
      const packetSha256 = createHash('sha256').update(testCase.packets.join('\n')).digest('hex')
      const reuseSeed = seedState?.case === caseId && seedState.effort === effort
      if (reuseSeed && seedState.packetSha256 !== packetSha256) {
        throw new Error('Saved seed differs from current case inputs')
      }
      const seed = reuseSeed
        ? seedState.stage
        : await runNativeTurn(runtime, {
            label: 'seed',
            effort,
            prompt: `This is a synthetic project. Read packet-0.txt, packet-1.txt and packet-2.txt in three separate shell commands (each file is bounded so no output truncates). ${testCase.seedInstructions ?? `Later implement the pending pure function and return these exact project facts: ${Object.keys(testCase.facts).join(', ')}.`} Preserve later corrections. Read all three files now, do not implement or summarize, then reply exactly READY. Do not access any other files or services, and do not create agents.`
          })
      if (!seed.answer.includes('READY') || seed.packetsObserved.length !== 3) {
        throw new Error('Seed did not finish ingestion')
      }
      results.seeds.push({
        case: caseId,
        effort,
        packetSha256,
        packetChars: testCase.packets.reduce((n, p) => n + p.length, 0),
        stage: seed
      })
      await save()
      const modes = caseId === 'dispatch' ? ['intact', 'auto'] : ['auto', 'intact']
      for (const mode of modes) {
        const preparation =
          mode === 'auto' && caseId === 'late-recall'
            ? await runNativeTurn(runtime, {
                label: 'compact-before-question',
                effort,
                parent: seed.threadId,
                autoLimit,
                prompt:
                  'Continue holding the project context for the pending selectJobs implementation. Do not implement or use tools. Reply exactly READY.'
              })
            : undefined
        const answer = await runNativeTurn(runtime, {
          label: 'answer',
          effort,
          parent: preparation?.threadId ?? seed.threadId,
          ...(mode === 'auto' ? { autoLimit } : {}),
          prompt: testCase.finalPrompt
        })
        const stage = preparation
          ? {
              ...answer,
              startedAt: preparation.startedAt,
              elapsedMs: preparation.elapsedMs + answer.elapsedMs,
              requests: [...preparation.requests, ...answer.requests],
              compactions: [...preparation.compactions, ...answer.compactions],
              errors: [...preparation.errors, ...answer.errors],
              toolItems: [...preparation.toolItems, ...answer.toolItems]
            }
          : answer
        const score = scoreQualityCase(testCase, stage.answer)
        const valid =
          stage.toolItems.length === 0 &&
          stage.runtime.model === values.model &&
          stage.runtime.effort === effort &&
          (mode === 'auto' ? stage.compactions.length > 0 : stage.compactions.length === 0)
        results.runs.push({ case: caseId, effort, mode, stage, score, valid })
        await save()
        console.log(
          JSON.stringify({
            client: values.client,
            case: caseId,
            effort,
            mode,
            score: `${score.passed}/${score.total}`,
            valid,
            compactions: stage.compactions.length,
            elapsedMs: stage.elapsedMs
          })
        )
        if (!valid) {
          throw new Error(
            'Invalid comparison: source re-read or compaction manipulation did not match its condition'
          )
        }
      }
    }
  }
} catch (error) {
  results.errors.push(runtime.redact(String(error)))
  process.exitCode = 1
  console.error(runtime.redact(String(error)))
} finally {
  results.finishedAt = new Date().toISOString()
  await save()
}
