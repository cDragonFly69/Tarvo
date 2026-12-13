import type { DirEntry } from '../../../../shared/file-listing/directory-entry'
import type { RuntimeFileReadChunkResult } from '../../../../shared/file-content/runtime-file-read'
import type { FileBytesWritePrecondition } from '../../../../shared/file-write/file-bytes-write'
import type {
  FileWriteDiskPrecondition,
  FileWriteResult
} from '../../../../shared/file-write/file-write-disk-precondition'
import type { LocalFileContent } from '../../../filesystem/local-file-io/filesystem-file-content-inspection'
import { RustFileIoWorker } from './rust-file-io-worker'

type FileIoRequestPayload =
  | {
      op: 'read_file'
      filePath: string
      includeLocalLogMetadata?: boolean
      imageBySignature?: boolean
    }
  | {
      op: 'read_file_chunk'
      filePath: string
      offset: number
      length: number
    }
  | {
      op: 'read_dir'
      dirPath: string
      followSymlinks?: boolean
      canonicalizableRoots?: readonly string[]
      exactRoots?: readonly string[]
      registeredWorktreeRoots?: readonly string[]
      allowAnySymlinkTarget?: boolean
    }
  | { op: 'stat'; filePath: string }
  | { op: 'path_exists'; filePath: string }
  | { op: 'paths_exist'; filePaths: readonly string[] }
  | {
      op: 'write_file'
      filePath: string
      content: string
      diskPrecondition?: FileWriteDiskPrecondition
    }
  | {
      op: 'write_file_bytes'
      filePath: string
      bytesBase64: string
      diskPrecondition: FileBytesWritePrecondition
    }
  | { op: 'create_file'; filePath: string }
  | { op: 'create_dir'; dirPath: string }
  | { op: 'delete_path'; targetPath: string; recursive?: boolean }
  | { op: 'copy_file'; sourcePath: string; destinationPath: string }

type FileIoResponsePayload = {
  ok?: boolean
  error?: string
  code?: string
  file?: LocalFileContent
  chunk?: RuntimeFileReadChunkResult
  entries?: DirEntry[]
  stat?: { size: number; isDirectory: boolean; mtime: number }
  exists?: boolean
  results?: boolean[]
  result?: FileWriteResult
}

let sharedWorker: RustFileIoWorker<FileIoRequestPayload, FileIoResponsePayload> | null = null

function getFileIoWorker(): RustFileIoWorker<FileIoRequestPayload, FileIoResponsePayload> {
  if (!sharedWorker) {
    sharedWorker = new RustFileIoWorker<FileIoRequestPayload, FileIoResponsePayload>()
  }
  return sharedWorker
}

export function createRustFileIoClient(executable?: string) {
  const worker = executable
    ? new RustFileIoWorker<FileIoRequestPayload, FileIoResponsePayload>(executable)
    : getFileIoWorker()

  return {
    async readFile(params: {
      filePath: string
      includeLocalLogMetadata?: boolean
      imageBySignature?: boolean
    }): Promise<LocalFileContent> {
      const response = await worker.request({
        op: 'read_file',
        filePath: params.filePath,
        includeLocalLogMetadata: params.includeLocalLogMetadata,
        imageBySignature: params.imageBySignature
      })
      if (!response.file) {
        throw new Error('Invalid workspace-file-io read_file response')
      }
      return response.file
    },

    async readFileChunk(params: {
      filePath: string
      offset: number
      length: number
    }): Promise<RuntimeFileReadChunkResult> {
      const response = await worker.request({
        op: 'read_file_chunk',
        filePath: params.filePath,
        offset: params.offset,
        length: params.length
      })
      if (!response.chunk) {
        throw new Error('Invalid workspace-file-io read_file_chunk response')
      }
      return response.chunk
    },

    async readDir(params: {
      dirPath: string
      followSymlinks?: boolean
      canonicalizableRoots?: readonly string[]
      exactRoots?: readonly string[]
      registeredWorktreeRoots?: readonly string[]
      allowAnySymlinkTarget?: boolean
    }): Promise<DirEntry[]> {
      const response = await worker.request({
        op: 'read_dir',
        dirPath: params.dirPath,
        followSymlinks: params.followSymlinks,
        canonicalizableRoots: params.canonicalizableRoots,
        exactRoots: params.exactRoots,
        registeredWorktreeRoots: params.registeredWorktreeRoots,
        allowAnySymlinkTarget: params.allowAnySymlinkTarget
      })
      if (!response.entries) {
        throw new Error('Invalid workspace-file-io read_dir response')
      }
      return response.entries
    },

    async stat(filePath: string): Promise<{ size: number; isDirectory: boolean; mtime: number }> {
      const response = await worker.request({ op: 'stat', filePath })
      if (!response.stat) {
        throw new Error('Invalid workspace-file-io stat response')
      }
      return response.stat
    },

    async pathExists(filePath: string): Promise<boolean> {
      const response = await worker.request({ op: 'path_exists', filePath })
      return response.exists === true
    },

    async pathsExist(filePaths: readonly string[]): Promise<boolean[]> {
      const response = await worker.request({ op: 'paths_exist', filePaths })
      if (!response.results) {
        throw new Error('Invalid workspace-file-io paths_exist response')
      }
      return response.results
    },

    async writeFile(params: {
      filePath: string
      content: string
      diskPrecondition?: FileWriteDiskPrecondition
    }): Promise<FileWriteResult> {
      const response = await worker.request({
        op: 'write_file',
        filePath: params.filePath,
        content: params.content,
        diskPrecondition: params.diskPrecondition
      })
      if (!response.result) {
        throw new Error('Invalid workspace-file-io write_file response')
      }
      return response.result
    },

    async writeFileBytes(params: {
      filePath: string
      bytes: Uint8Array
      diskPrecondition: FileBytesWritePrecondition
    }): Promise<FileWriteResult> {
      const response = await worker.request({
        op: 'write_file_bytes',
        filePath: params.filePath,
        bytesBase64: Buffer.from(params.bytes).toString('base64'),
        diskPrecondition: params.diskPrecondition
      })
      if (!response.result) {
        throw new Error('Invalid workspace-file-io write_file_bytes response')
      }
      return response.result
    },

    async createFile(filePath: string): Promise<void> {
      await worker.request({ op: 'create_file', filePath })
    },

    async createDir(dirPath: string): Promise<void> {
      await worker.request({ op: 'create_dir', dirPath })
    },

    async deletePath(targetPath: string, recursive = false): Promise<void> {
      await worker.request({ op: 'delete_path', targetPath, recursive })
    },

    async copyFile(sourcePath: string, destinationPath: string): Promise<void> {
      await worker.request({ op: 'copy_file', sourcePath, destinationPath })
    },

    dispose(): void {
      if (executable) {
        worker.dispose()
      }
    }
  }
}
