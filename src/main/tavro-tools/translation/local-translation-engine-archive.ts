import { chmod, lstat, mkdtemp, readdir, rename, rm } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { readCheckedProcessStdout } from '../../process-output/checked-process-stdout'
import { assertRegularToolFile, privateToolDirectory } from '../tavro-tool-files'

async function findFilesRecursively(dir: string): Promise<string[]> {
  const entries = await readdir(dir, { withFileTypes: true })
  const results: string[] = []
  for (const entry of entries) {
    const full = join(dir, entry.name)
    if (entry.isDirectory()) {
      results.push(...(await findFilesRecursively(full)))
    } else if (entry.isFile()) {
      results.push(full)
    }
  }
  return results
}

async function chmodExtractedExecutables(dir: string, binaryName: string): Promise<void> {
  const entries = await readdir(dir, { withFileTypes: true })
  for (const entry of entries) {
    const full = join(dir, entry.name)
    if (entry.isDirectory()) {
      await chmodExtractedExecutables(full, binaryName)
    } else if (
      entry.isFile() &&
      !entry.isSymbolicLink() &&
      (entry.name === binaryName || entry.name.endsWith('.dylib'))
    ) {
      await chmod(full, 0o755)
    }
  }
}

export async function extractLocalEngineArchive(
  archivePath: string,
  engineDir: string,
  binaryName: string
): Promise<string> {
  const parentDir = await privateToolDirectory(dirname(engineDir))
  const stagingRoot = await mkdtemp(join(parentDir, '.llama-server-staging-'))
  try {
    await readCheckedProcessStdout({
      program: '/usr/bin/ditto',
      args: ['-x', '-k', archivePath, stagingRoot],
      timeoutMs: 60_000
    })
    const files = await findFilesRecursively(stagingRoot)
    const serverFile = files.find((file) => file.endsWith(`/${binaryName}`))
    if (!serverFile) {
      throw new Error('安装本机翻译组件失败，未找到可执行程序。')
    }
    const sourceBinDir = dirname(serverFile)
    await chmodExtractedExecutables(sourceBinDir, binaryName)
    await readCheckedProcessStdout({
      program: '/usr/bin/xattr',
      args: ['-dr', 'com.apple.quarantine', sourceBinDir],
      timeoutMs: 15_000
    }).catch(() => {})

    await assertRegularToolFile(join(sourceBinDir, binaryName))

    const existing = await lstat(engineDir).catch(() => null)
    const backupDir = existing ? `${engineDir}.backup-${Date.now()}` : null
    if (backupDir) {
      await rename(engineDir, backupDir)
    }
    try {
      await rename(sourceBinDir, engineDir)
    } catch (error) {
      if (backupDir) {
        await rename(backupDir, engineDir).catch(() => {})
      }
      throw error
    }
    if (backupDir) {
      await rm(backupDir, { recursive: true, force: true })
    }

    const targetBin = join(engineDir, binaryName)
    await assertRegularToolFile(targetBin)
    return targetBin
  } finally {
    await rm(stagingRoot, { recursive: true, force: true })
    await rm(archivePath, { force: true })
  }
}
