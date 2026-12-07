import assert from 'node:assert/strict'
import { mkdtemp, mkdir, readFile, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createHash } from 'node:crypto'
import {
  installBundledSkills,
  previewBundledSkillInstall
} from '../../../../src/main/skills/bundled-skill-install/bundled-skill-installation'
import {
  AGY_HOME_SKILL_FOLDERS,
  linkAntigravityUserSkills
} from '../../../../src/main/antigravity/antigravity-chat-user-skills'
import { resolveSkillProviderDestinations } from '../../../../src/main/skills/providers/skill-provider-destinations'

const name = 'gemini-frontend-design'
const temporary = await mkdtemp(join(tmpdir(), 'tavro-design-skill-'))
const home = join(temporary, 'home')
const privateHome = join(temporary, 'private-api-home')
const evidence = new URL('./skill-install.json', import.meta.url)
const record: Record<string, unknown> = { passed: false }
try {
  await mkdir(home, { recursive: true })
  const input = {
    destination: { scope: 'global' as const, homeDirectory: home },
    agents: ['antigravity', 'codex', 'claude'] as const,
    names: [name],
    stateDirectory: join(temporary, 'state')
  }
  const plan = await previewBundledSkillInstall(input)
  const installed = await installBundledSkills(input, plan.planDigest)
  assert.equal(installed.skills[0]?.status, 'ran')
  assert(installed.skills[0]?.ops.every((op) => op.status === 'done'))
  const expected = await readFile(
    new URL('../../../../skills/gemini-frontend-design/SKILL.md', import.meta.url),
    'utf8'
  )
  const placements = [
    join(home, '.agents', 'skills', name, 'SKILL.md'),
    join(home, '.gemini', 'config', 'skills', name, 'SKILL.md'),
    join(home, '.claude', 'skills', name, 'SKILL.md')
  ]
  for (const placement of placements) {
    assert.equal(await readFile(placement, 'utf8'), expected)
  }
  const codex = resolveSkillProviderDestinations({
    scope: 'global',
    homeDirectory: home,
    detectedProviders: ['codex']
  }).find((destination) => destination.provider === 'codex')
  assert.equal(codex?.readsCanonicalRoot, true)
  assert.equal(join(codex!.rootPath, name, 'SKILL.md'), placements[0])
  await mkdir(privateHome)
  await linkAntigravityUserSkills(privateHome, home, process.platform, AGY_HOME_SKILL_FOLDERS)
  const apiSkill = join(privateHome, 'config', 'skills', name, 'SKILL.md')
  assert.equal(await readFile(apiSkill, 'utf8'), expected)
  assert.equal(await realpath(apiSkill), await realpath(placements[0]))
  const after = await previewBundledSkillInstall(input)
  assert(after.skills[0]?.ops.every((op) => op.kind === 'keep'))
  Object.assign(record, {
    passed: true,
    name,
    sha256: createHash('sha256').update(expected).digest('hex'),
    agents: input.agents,
    privateApiHomeReadsSameSkill: true,
    codexReadsCanonicalRoot: true,
    secondInstallPlanKeepsFiles: true,
    placements: placements.map((placement) => placement.slice(home.length))
  })
} finally {
  await rm(temporary, { recursive: true, force: true })
  record.temporaryRemoved = true
  await writeFile(evidence, `${JSON.stringify(record, null, 2)}\n`)
}
console.log(JSON.stringify(record))
