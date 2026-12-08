import { mkdtemp, realpath, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, parse } from 'node:path'
import { expect, it } from 'vitest'
import { resolveHiddenProbeCwd, resolveHiddenProbeCwdAsync } from './hidden-probe-cwd'

it('reuses the canonical probe directory and rejects a root alias or regular file', async () => {
  const root = await mkdtemp(join(tmpdir(), 'tavro-probe-cwd-'))
  const options = { userDataPath: root }
  const probe = join(root, 'rate-limit-pty-cwd')
  try {
    expect(await resolveHiddenProbeCwdAsync(options)).toBe(await realpath(probe))
    expect(resolveHiddenProbeCwd(options)).toBe(await realpath(probe))
    await rm(probe, { recursive: true })
    await symlink(parse(root).root, probe, process.platform === 'win32' ? 'junction' : 'dir')
    await expect(resolveHiddenProbeCwdAsync(options)).rejects.toThrow('not a safe directory')
    expect(() => resolveHiddenProbeCwd(options)).toThrow('not a safe directory')
    await rm(probe)
    await writeFile(probe, 'not a directory')
    await expect(resolveHiddenProbeCwdAsync(options)).rejects.toThrow()
    expect(() => resolveHiddenProbeCwd(options)).toThrow()
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})
