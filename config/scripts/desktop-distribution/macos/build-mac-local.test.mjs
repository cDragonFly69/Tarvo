import { describe, expect, it } from 'vitest'
import { parseLocalTavrodTargets } from '../../tavrod-distribution/template/local-tavrod-template-provisioning.mjs'
import { buildLocalMacEnvironment, runLocalMacBuild } from './build-mac-local.mjs'

const identity = { commit: 'abc123def456', version: '1.4.217-local.1.abc123def456' }

describe('local macOS packaging', () => {
  it('prepares the tavrod server template and requires it before electron-builder runs', () => {
    const calls = []
    runLocalMacBuild({
      args: ['--publish', 'never'],
      env: { HOME: '/tmp/home' },
      cwd: '/tmp/repo',
      getIdentity: () => identity,
      prepareTemplate: (options) => {
        calls.push(['prepare', options.root, options.targets])
      },
      execFile: (program, args, options) => {
        calls.push(['electron-builder', program, args, options.env])
      }
    })

    const targets = parseLocalTavrodTargets({})
    expect(calls[0]).toEqual(['prepare', '/tmp/repo', targets])
    const [, program, args, env] = calls[1]
    expect(program).toBe(process.platform === 'win32' ? 'pnpm.cmd' : 'pnpm')
    expect(args).toEqual([
      'exec',
      'electron-builder',
      '--config',
      'config/electron-builder.config.cjs',
      '--mac',
      '--publish',
      'never'
    ])
    expect(env).toEqual({
      HOME: '/tmp/home',
      TAVRO_REQUIRE_TAVROD_TEMPLATE: '1',
      TAVRO_TAVROD_TEMPLATE_VERIFY_TARGETS: targets.join(','),
      TAVRO_BUILD_COMMIT: identity.commit,
      TAVRO_LOCAL_BUILD_VERSION: identity.version
    })
  })

  it('never starts electron-builder when the template cannot be prepared', () => {
    let built = false
    expect(() =>
      runLocalMacBuild({
        env: {},
        cwd: '/tmp/repo',
        getIdentity: () => identity,
        prepareTemplate: () => {
          throw new Error('template missing')
        },
        execFile: () => {
          built = true
        }
      })
    ).toThrow('template missing')
    expect(built).toBe(false)
  })

  it('always sets the required-template flag for local mac builds', () => {
    expect(buildLocalMacEnvironment(identity, {}).TAVRO_REQUIRE_TAVROD_TEMPLATE).toBe('1')
  })
})
