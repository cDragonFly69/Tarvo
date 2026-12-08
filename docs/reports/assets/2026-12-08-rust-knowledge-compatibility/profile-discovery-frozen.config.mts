import { existsSync, readFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import configuration from '../../../../config/vitest.config.ts'

const root = process.cwd()
const snapshot = join(
  root,
  'docs/reports/assets/2026-12-08-rust-knowledge-compatibility/profile-discovery-before'
)

const frozenSource = {
  name: 'frozen-profile-discovery-source',
  enforce: 'pre' as const,
  load(id: string) {
    const file = relative(root, id.split('?')[0])
    if (file.endsWith('.test.ts') && process.env.TAVRO_FROZEN_PROFILE_TESTS !== '1') {
      return undefined
    }
    const path = join(snapshot, `${file}.txt`)
    if (!existsSync(path)) {
      return undefined
    }
    console.info(`Frozen source: ${file}`)
    return readFileSync(path, 'utf8')
  }
}

export default {
  ...configuration,
  test: {
    ...configuration.test,
    projects: configuration.test.projects.map((project) => ({
      ...project,
      plugins: [frozenSource, ...project.plugins]
    }))
  }
}
