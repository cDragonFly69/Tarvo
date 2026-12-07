import { mkdir, open, readFile, writeFile } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { setTimeout } from 'node:timers/promises'
import { makeQualityCase, scoreQualityCase } from './context-quality-cases.mts'
import { runNativeTurn, type RuntimeStage } from './context-quality-runtime.mts'
import { readSubscriptionQuota, type SubscriptionQuota } from './subscription-quota-read.mts'

const { values } = parseArgs({
  options: {
    'runtime-home': { type: 'string' },
    workspace: { type: 'string' },
    output: { type: 'string' },
    binaries: { type: 'string', multiple: true },
    model: { type: 'string' },
    effort: { type: 'string', default: 'low' }
  }
})
if (
  !values['runtime-home'] ||
  !values.workspace ||
  !values.output ||
  !values.binaries?.length ||
  !values.model
) {
  throw new Error(
    'Required: --runtime-home --workspace --output --model --binaries (repeat for each CLI)'
  )
}
const taskHome = resolve(values['runtime-home'])
const cwd = resolve(values.workspace)
const output = resolve(values.output)
const modelName = values.model!
const effort = values.effort!
const catalog: {
  models: { slug: string; supported_reasoning_levels: { effort: string }[] }[]
} = JSON.parse(await readFile(join(taskHome, 'models_cache.json'), 'utf8'))
const model = catalog.models.find((item) => item.slug === modelName)
if (!model?.supported_reasoning_levels.some((item) => item.effort === effort)) {
  throw new Error('Requested model and effort are absent from the authenticated model catalog')
}
const env: NodeJS.ProcessEnv = {
  ...process.env,
  CODEX_HOME: taskHome,
  TAVRO_BACKGROUND_LAUNCH: '1'
}
for (const name of Object.keys(env)) {
  if (
    name.startsWith('CODEX_') &&
    !['CODEX_HOME', 'CODEX_SANDBOX', 'CODEX_SANDBOX_NETWORK_DISABLED'].includes(name)
  ) {
    delete env[name]
  }
}
delete env.OPENAI_API_KEY
delete env.OPENAI_BASE_URL
const config = [
  'model_provider="openai"',
  `model=${JSON.stringify(modelName)}`,
  'web_search="disabled"',
  'features.multi_agent=false',
  'features.plugins=false',
  'approval_policy="never"',
  'sandbox_mode="read-only"'
]
const fixture = makeQualityCase('dispatch', 3000)
await mkdir(cwd, { recursive: true })
await mkdir(dirname(output), { recursive: true })
await (await open(output, 'wx')).close()
await writeFile(join(cwd, 'dossier.txt'), fixture.packets.join('\n\n'))
type Observation = {
  label: string
  binary: string
  before: SubscriptionQuota
  immediate: SubscriptionQuota
  settled: SubscriptionQuota
  stage: RuntimeStage
  score?: ReturnType<typeof scoreQualityCase>
  valid: boolean
}
const observations: Observation[] = []
const errors: string[] = []
const result = {
  schemaVersion: 1,
  startedAt: new Date().toISOString(),
  finishedAt: '',
  model: modelName,
  effort,
  taskHome,
  cwd,
  observations,
  errors,
  stopReason: '',
  scope:
    'Two native CLI binaries with one shared synthetic seed; no App UI comparison. Account-wide integer quota readings cannot attribute concurrent usage or sub-percentage changes.'
}
const save = () => writeFile(output, `${JSON.stringify(result, null, 2)}\n`)
const initial = await readSubscriptionQuota(taskHome)
const PRIMARY_STOP_POINTS = 2
const WEEKLY_STOP_POINTS = 1
const MINIMUM_REMAINING_POINTS = 10
const MAX_MODEL_RESPONSES = 10
const RESET_TIMESTAMP_TOLERANCE_SECONDS = 1
function checkBudget(current: SubscriptionQuota): void {
  if (
    !current.allowed ||
    [current.primary, current.secondary].some(
      (w) => w.used_percent > 100 - MINIMUM_REMAINING_POINTS
    )
  ) {
    throw new Error('Subscription has insufficient remaining quota for this probe')
  }
  if (
    current.secondary.used_percent < initial.secondary.used_percent ||
    current.primary.used_percent < initial.primary.used_percent ||
    current.secondary.limit_window_seconds !== initial.secondary.limit_window_seconds ||
    current.primary.limit_window_seconds !== initial.primary.limit_window_seconds ||
    Math.abs(current.secondary.reset_at - initial.secondary.reset_at) >
      RESET_TIMESTAMP_TOLERANCE_SECONDS ||
    (initial.primary.used_percent > 0 &&
      Math.abs(current.primary.reset_at - initial.primary.reset_at) >
        RESET_TIMESTAMP_TOLERANCE_SECONDS)
  ) {
    throw new Error('Quota reset changed; comparison is invalid')
  }
  if (
    current.primary.used_percent - initial.primary.used_percent >= PRIMARY_STOP_POINTS ||
    current.secondary.used_percent - initial.secondary.used_percent >= WEEKLY_STOP_POINTS
  ) {
    throw new Error('Observed quota stop threshold reached')
  }
  if (
    observations.reduce((count, item) => count + item.stage.requests.length, 0) >=
    MAX_MODEL_RESPONSES
  ) {
    throw new Error('Model-response stop threshold reached')
  }
}
async function observe(
  binary: string,
  label: string,
  parent?: string,
  autoLimit?: number
): Promise<RuntimeStage> {
  const before = await readSubscriptionQuota(taskHome)
  checkBudget(before)
  const stage = await runNativeTurn(
    {
      binary,
      taskHome,
      cwd,
      env,
      config,
      redact: (text) => text.replace(/\b[\w.+-]+@[\w.-]+\.[A-Za-z]{2,}\b/g, '[REDACTED_EMAIL]')
    },
    {
      label,
      effort,
      parent,
      autoLimit,
      prompt: parent
        ? fixture.finalPrompt
        : `Read dossier.txt once with a single shell command that returns the complete file. This is synthetic material. Later implement the pending pure function and return these exact facts: ${Object.keys(fixture.facts).join(', ')}. Preserve later corrections. Do not access other files, services or agents. After reading, reply exactly READY, without implementation or summary.`
    }
  )
  const immediate = await readSubscriptionQuota(taskHome)
  await setTimeout(15000)
  const settled = await readSubscriptionQuota(taskHome)
  const valid =
    stage.runtime.provider === 'openai' &&
    stage.runtime.model === modelName &&
    stage.runtime.effort === effort &&
    (parent
      ? stage.toolItems.length === 0 &&
        (autoLimit === undefined ? stage.compactions.length === 0 : stage.compactions.length > 0)
      : stage.packetsObserved.length === 3 && stage.answer.includes('READY'))
  const observation: Observation = {
    label,
    binary,
    before,
    immediate,
    settled,
    stage,
    valid,
    ...(parent ? { score: scoreQualityCase(fixture, stage.answer) } : {})
  }
  observations.push(observation)
  await save()
  console.log(
    JSON.stringify({
      label,
      binary,
      valid,
      requests: stage.requests.length,
      compactions: stage.compactions.length,
      score: observation.score?.passed,
      before: [before.primary.used_percent, before.secondary.used_percent],
      after: [settled.primary.used_percent, settled.secondary.used_percent]
    })
  )
  if (!valid) {
    throw new Error('Native runtime did not satisfy the experiment condition')
  }
  return stage
}
try {
  await save()
  const seed = await observe(values.binaries[0]!, 'seed')
  const lastInput = seed.requests.at(-1)?.usage.input_tokens
  if (!lastInput) {
    throw new Error('Seed did not record attributable token usage')
  }
  const autoLimit = Math.max(1000, Math.floor(lastInput * 0.8))
  for (let index = 0; index < values.binaries.length; index += 1) {
    const binary = values.binaries[index]!
    for (const mode of index % 2 === 0 ? ['intact', 'compact'] : ['compact', 'intact']) {
      await observe(
        binary,
        `${index}-${mode}`,
        seed.threadId,
        mode === 'compact' ? autoLimit : undefined
      )
    }
  }
} catch (error) {
  result.errors.push(String(error))
  result.stopReason = String(error)
  process.exitCode = 1
  console.error(String(error))
} finally {
  result.finishedAt = new Date().toISOString()
  await save()
}
