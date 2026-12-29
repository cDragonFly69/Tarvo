import { lstat, mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

const checkout = await realpath(fileURLToPath(new URL('../../../', import.meta.url)))
const prefix = 'tavro-build-scratch-'
const marker = '.tavro-build-scratch.json'
const [command, ...args] = process.argv.slice(2)

async function clean(root, input, apply) {
  const target = resolve(input)
  if ((await realpath(dirname(target))) !== root || !basename(target).startsWith(prefix)) {
    throw new Error(`Outside Tavro scratch space: ${input}`)
  }
  const directory = join(root, basename(target))
  const info = await lstat(directory)
  if (!info.isDirectory() || (await realpath(directory)) !== directory) {
    throw new Error(`Expected a real scratch directory: ${input}`)
  }
  const metadata = join(directory, marker)
  if (
    !(await lstat(metadata)).isFile() ||
    JSON.parse(await readFile(metadata, 'utf8')).checkout !== checkout
  ) {
    throw new Error(`Scratch directory belongs to another checkout: ${input}`)
  }
  const cwd = relative(directory, await realpath(process.cwd()))
  if (!isAbsolute(cwd) && cwd !== '..' && !cwd.startsWith(`..${sep}`)) {
    throw new Error(`Leave the scratch directory before cleaning: ${input}`)
  }
  if (apply) {
    await rm(directory, { recursive: true })
  }
  console.log(`${apply ? 'Removed' : 'Would remove'} ${directory}`)
}

try {
  const root = await realpath(tmpdir())
  if (command === 'create' && args.length === 0) {
    const directory = await mkdtemp(join(root, prefix))
    await writeFile(join(directory, marker), JSON.stringify({ checkout }), { flag: 'wx' })
    await mkdir(join(directory, 'artifacts'))
    console.log(join(directory, 'artifacts'))
  } else if (command === 'clean') {
    const apply = args[0] === '--apply'
    const [target, ...extra] = apply ? args.slice(1) : args
    if (!target || extra.length !== 0 || basename(resolve(target)) !== 'artifacts') {
      throw new Error('Usage: build-scratch clean [--apply] <path printed by create>')
    }
    await clean(root, dirname(resolve(target)), apply)
  } else {
    throw new Error('Usage: build-scratch create | clean [--apply] <artifact path>')
  }
} catch (error) {
  console.error(error.message)
  process.exitCode = 1
}
