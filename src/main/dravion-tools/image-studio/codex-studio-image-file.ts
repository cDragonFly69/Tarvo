import { realpath } from 'node:fs/promises'
import { isAbsolute, join, relative, sep } from 'node:path'
import {
  MAX_STUDIO_IMAGE_BYTES,
  type StudioImageMime
} from '../../../shared/dravion-tools/image-studio-contract'
import { readToolFile } from '../dravion-tool-files'
import { readStudioImageMime } from './studio-image'

const OUTSIDE_IMAGE_DIRECTORY = '图片回执不属于本次 Codex 调用目录。'

function isChildPath(path: string): boolean {
  return path !== '' && path !== '..' && !path.startsWith(`..${sep}`) && !isAbsolute(path)
}

export async function readCodexStudioImage(input: {
  home: string
  sharedHome?: string
  threadId: string
  path: string
  since: number
}): Promise<{ mime: StudioImageMime; bytes: Buffer }> {
  if (!isAbsolute(input.path) || !isChildPath(input.threadId) || /[\\/]/.test(input.threadId)) {
    throw new Error(OUTSIDE_IMAGE_DIRECTORY)
  }
  const accountHome = await realpath(input.home)
  const ownImages = join(accountHome, 'generated_images')
  const images = await realpath(ownImages)
  // The existing history service links managed images to the system store. Authorize only
  // that exact root; resolving an arbitrary link would allow unrelated files into the studio.
  if (images !== ownImages) {
    const sharedImages = input.sharedHome
      ? join(await realpath(input.sharedHome), 'generated_images')
      : undefined
    if (images !== sharedImages) {
      throw new Error(OUTSIDE_IMAGE_DIRECTORY)
    }
  }
  const directory = join(images, input.threadId)
  if (relative(images, directory) !== input.threadId || (await realpath(directory)) !== directory) {
    throw new Error(OUTSIDE_IMAGE_DIRECTORY)
  }
  // Codex may report either its CODEX_HOME spelling or the canonical shared store spelling.
  const name = [join(ownImages, input.threadId), directory]
    .map((root) => relative(root, input.path))
    .find(isChildPath)
  if (!name) {
    throw new Error(OUTSIDE_IMAGE_DIRECTORY)
  }
  const bytes = await readToolFile(directory, name, MAX_STUDIO_IMAGE_BYTES, input.since)
  return { mime: readStudioImageMime(name, bytes), bytes }
}
