import { defineFixture } from '../../../component-fixtures/component-fixture'
import type { DiscoveredSkill } from '../../../../../shared/skills/discovery/skills'
import type { BundledSkillPlan } from '../../../../../shared/skills/bundled/bundled-skill-plan'
import { pinFixtureLanguage, waitForFixtureLanguage } from '../skill-fixture-language'
import { FEATURED_SKILL_NAME, FeaturedSkillCatalog } from './FeaturedSkillCatalog'

const SKILL_PATH = `/home/dev/.agents/skills/${FEATURED_SKILL_NAME}`
const INSTALLED_SKILL: DiscoveredSkill = {
  id: 'featured-design-skill',
  name: FEATURED_SKILL_NAME,
  description: null,
  providers: ['agent-skills'],
  sourceKind: 'home',
  sourceLabel: 'Shared skills',
  rootPath: '/home/dev/.agents/skills',
  directoryPath: SKILL_PATH,
  skillFilePath: `${SKILL_PATH}/SKILL.md`,
  installed: true,
  updatedAt: null
}

function catalogFixture(installed: boolean, width = 720, language: 'en' | 'zh' = 'en') {
  return defineFixture({
    width,
    store: { runtimeEnvironmentCatalogSettled: true },
    setup: () => {
      pinFixtureLanguage(language)
      window.api.skills.bundledPlan = async (): Promise<BundledSkillPlan> => ({
        scope: 'global',
        homeDirectory: '/home/dev',
        planDigest: 'a'.repeat(64),
        skills: [
          {
            name: FEATURED_SKILL_NAME,
            digest: 'b'.repeat(64),
            ops: [
              {
                kind: installed ? 'keep' : 'write',
                path: SKILL_PATH,
                role: 'shared',
                agents: [],
                observed: installed
                  ? { kind: 'folder', entries: ['SKILL.md:file'], skillDigest: 'b'.repeat(64) }
                  : { kind: 'absent' },
                cleanup: [],
                ...(installed ? {} : { content: 'files' as const })
              }
            ]
          }
        ]
      })
    },
    render: () => (
      <div className="p-4">
        <FeaturedSkillCatalog
          skills={installed ? [INSTALLED_SKILL] : []}
          loading={false}
          error={null}
          onRecheck={() => undefined}
        />
      </div>
    ),
    interact: (frame) => waitForFixtureLanguage(frame, language)
  })
}

export const available = catalogFixture(false)
export const installed = catalogFixture(true)
export const narrow = catalogFixture(false, 360)
export const availableZh = catalogFixture(false, 720, 'zh')
