import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { extractSkillInvocations } from './skill-invocation-extractor'
import { scanSkillInventory } from './skill-inventory-scanner'
import { clearSkillStatsCache, getSkillUsageStats } from './skill-stats-service'

const tempDirs: string[] = []

async function createTempHome(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), 'tavro-skill-stats-'))
  tempDirs.push(dir)
  return dir
}

afterEach(async () => {
  clearSkillStatsCache()
  await Promise.all(tempDirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })))
})

describe('main skill-stats async scanners', () => {
  it('scans personal, plugin, bot, and builtin skill directories asynchronously and skips missing roots', async () => {
    const home = await createTempHome()

    await mkdir(join(home, '.claude', 'skills', 'brainstorming'), { recursive: true })
    await writeFile(
      join(home, '.claude', 'skills', 'brainstorming', 'SKILL.md'),
      '---\nname: brainstorming\ndescription: Explore design options\n---\n# Brainstorming\n',
      'utf8'
    )

    await mkdir(join(home, '.tavro', 'bots', 'helper-bot', 'skills', 'bot-helper'), {
      recursive: true
    })
    await writeFile(
      join(home, '.tavro', 'bots', 'helper-bot', 'skills', 'bot-helper', 'SKILL.md'),
      '---\nname: bot-helper\ndescription: Bot specific skill\n---\n',
      'utf8'
    )

    await mkdir(join(home, '.gemini', 'config', 'plugins', 'pilah', 'skills', 'pilah'), {
      recursive: true
    })
    await writeFile(
      join(home, '.gemini', 'config', 'plugins', 'pilah', 'skills', 'pilah', 'SKILL.md'),
      '---\nname: pilah\ndescription: Cross-file verification\n---\n',
      'utf8'
    )

    await mkdir(join(home, '.gemini', 'antigravity-cli', 'builtin', 'skills', 'agy-help'), {
      recursive: true
    })
    await writeFile(
      join(home, '.gemini', 'antigravity-cli', 'builtin', 'skills', 'agy-help', 'SKILL.md'),
      '---\nname: agy-help\ndescription: Builtin docs\n---\n',
      'utf8'
    )

    const inventory = await scanSkillInventory({ homeDir: home })
    expect(inventory.map((item) => `${item.sourceGroup}:${item.name}`)).toEqual([
      'builtin:agy-help',
      'personal:bot-helper',
      'personal:brainstorming',
      'plugin:pilah'
    ])
    expect(inventory.find((item) => item.name === 'brainstorming')?.description).toBe(
      'Explore design options'
    )
  })

  it('extracts manual (/skill, $skill) and auto (SKILL.md tool read) invocations from session transcripts', async () => {
    const home = await createTempHome()
    const claudeProjectDir = join(home, '.claude', 'projects', 'demo-project')
    await mkdir(claudeProjectDir, { recursive: true })
    await writeFile(
      join(claudeProjectDir, 'session-1.jsonl'),
      [
        JSON.stringify({
          type: 'user',
          sessionId: 'sess-claude-1',
          timestamp: '2026-12-20T10:00:00.000Z',
          message: { role: 'user', content: 'Please run /brainstorming and /help on this feature' }
        }),
        JSON.stringify({
          type: 'assistant',
          sessionId: 'sess-claude-1',
          timestamp: '2026-12-20T10:01:00.000Z',
          message: {
            role: 'assistant',
            content: [
              {
                type: 'tool_use',
                name: 'Read',
                input: {
                  file_path: '/Users/dev/.gemini/config/plugins/pilah/skills/pilah/SKILL.md'
                }
              }
            ]
          }
        })
      ].join('\n'),
      'utf8'
    )

    const codexDir = join(home, '.codex', 'sessions', '2026', '12')
    await mkdir(codexDir, { recursive: true })
    await writeFile(
      join(codexDir, 'rollout-1.jsonl'),
      JSON.stringify({
        type: 'event_msg',
        timestamp: '2026-12-21T12:00:00.000Z',
        payload: {
          type: 'user_message',
          message: 'Use $tdd-workflow to write tests first'
        }
      }),
      'utf8'
    )

    const events = await extractSkillInvocations({
      homeDir: home,
      knownSkillNames: new Set(['brainstorming', 'pilah', 'tdd-workflow'])
    })

    expect(events).toHaveLength(3)
    expect(events.find((e) => e.skillName === 'brainstorming')).toMatchObject({
      engine: 'claude',
      trigger: 'manual',
      sessionId: 'sess-claude-1'
    })
    expect(events.find((e) => e.skillName === 'pilah')).toMatchObject({
      engine: 'claude',
      trigger: 'auto'
    })
    expect(events.find((e) => e.skillName === 'tdd-workflow')).toMatchObject({
      engine: 'codex',
      trigger: 'manual'
    })
  })

  it('caches snapshots and supports forceRefresh', async () => {
    const home = await createTempHome()
    await mkdir(join(home, '.claude', 'skills', 'first-skill'), { recursive: true })
    await writeFile(
      join(home, '.claude', 'skills', 'first-skill', 'SKILL.md'),
      '---\nname: first-skill\ndescription: First\n---\n',
      'utf8'
    )

    const first = await getSkillUsageStats({ homeDir: home })
    expect(first.cached).toBe(false)
    expect(first.inventory.map((s) => s.name)).toEqual(['first-skill'])

    const second = await getSkillUsageStats({ homeDir: home })
    expect(second.cached).toBe(true)

    await mkdir(join(home, '.claude', 'skills', 'second-skill'), { recursive: true })
    await writeFile(
      join(home, '.claude', 'skills', 'second-skill', 'SKILL.md'),
      '---\nname: second-skill\ndescription: Second\n---\n',
      'utf8'
    )

    const refreshed = await getSkillUsageStats({ homeDir: home, forceRefresh: true })
    expect(refreshed.cached).toBe(false)
    expect(refreshed.inventory.map((s) => s.name)).toEqual(['first-skill', 'second-skill'])
  })
})
