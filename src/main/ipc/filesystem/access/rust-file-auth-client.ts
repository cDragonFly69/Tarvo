import { RustMultiplexServiceWorker } from '../../../rust-runtime/rust-multiplex-client'

type FileAuthRequestPayload =
  | {
      op: 'resolve_authorized_path'
      targetPath: string
      canonicalizableRoots: readonly string[]
      exactRoots: readonly string[]
      registeredWorktreeRoots: readonly string[]
      preserveSymlink?: boolean
    }
  | {
      op: 'is_descendant_or_equal'
      targetPath: string
      basePath: string
    }
  | {
      op: 'find_symlink_below_root'
      rootPath: string
      path: string
      which: 'first' | 'deepest'
    }
  | {
      op: 'check_automatic_load_path'
      filePath: string
      windowsFlavor?: boolean
    }
  | {
      op: 'validate_git_relative_file_path'
      worktreePath: string
      filePath: string
    }
  | {
      op: 'validate_full_git_object_id'
      value: string
      label: string
    }

type FileAuthResponsePayload = {
  ok?: boolean
  error?: string
  resolvedPath?: string
  result?: boolean
  symlink?: string | null
  refused?: boolean
  isNetworkShare?: boolean
  relativePath?: string
  value?: string
}

let sharedAuthWorker: RustMultiplexServiceWorker<
  FileAuthRequestPayload,
  FileAuthResponsePayload
> | null = null

function getFileAuthWorker(): RustMultiplexServiceWorker<
  FileAuthRequestPayload,
  FileAuthResponsePayload
> {
  if (!sharedAuthWorker) {
    sharedAuthWorker = new RustMultiplexServiceWorker<
      FileAuthRequestPayload,
      FileAuthResponsePayload
    >({
      service: 'workspace-file-auth'
    })
  }
  return sharedAuthWorker
}

export function createRustFileAuthClient(executable?: string) {
  const worker = executable
    ? new RustMultiplexServiceWorker<FileAuthRequestPayload, FileAuthResponsePayload>({
        service: 'workspace-file-auth',
        executable
      })
    : getFileAuthWorker()

  return {
    async resolveAuthorizedPath(params: {
      targetPath: string
      canonicalizableRoots: readonly string[]
      exactRoots: readonly string[]
      registeredWorktreeRoots: readonly string[]
      preserveSymlink?: boolean
    }): Promise<string> {
      const response = await worker.request({
        op: 'resolve_authorized_path',
        targetPath: params.targetPath,
        canonicalizableRoots: params.canonicalizableRoots,
        exactRoots: params.exactRoots,
        registeredWorktreeRoots: params.registeredWorktreeRoots,
        preserveSymlink: params.preserveSymlink
      })
      if (typeof response.resolvedPath !== 'string') {
        throw new Error('Invalid workspace-file-auth resolve_authorized_path response')
      }
      return response.resolvedPath
    },

    async isDescendantOrEqual(targetPath: string, basePath: string): Promise<boolean> {
      const response = await worker.request({
        op: 'is_descendant_or_equal',
        targetPath,
        basePath
      })
      return response.result === true
    },

    async findSymlinkBelowRoot(
      rootPath: string,
      path: string,
      which: 'first' | 'deepest'
    ): Promise<string | null> {
      const response = await worker.request({
        op: 'find_symlink_below_root',
        rootPath,
        path,
        which
      })
      return response.symlink ?? null
    },

    async checkAutomaticLoadPath(
      filePath: string,
      windowsFlavor?: boolean
    ): Promise<{ refused: boolean; isNetworkShare: boolean }> {
      const response = await worker.request({
        op: 'check_automatic_load_path',
        filePath,
        windowsFlavor
      })
      return {
        refused: response.refused === true,
        isNetworkShare: response.isNetworkShare === true
      }
    },

    async validateGitRelativeFilePath(worktreePath: string, filePath: string): Promise<string> {
      const response = await worker.request({
        op: 'validate_git_relative_file_path',
        worktreePath,
        filePath
      })
      if (typeof response.relativePath !== 'string') {
        throw new Error('Invalid workspace-file-auth validate_git_relative_file_path response')
      }
      return response.relativePath
    },

    async validateFullGitObjectId(value: string, label: string): Promise<string> {
      const response = await worker.request({
        op: 'validate_full_git_object_id',
        value,
        label
      })
      if (typeof response.value !== 'string') {
        throw new Error('Invalid workspace-file-auth validate_full_git_object_id response')
      }
      return response.value
    },

    dispose(): void {
      if (executable) {
        worker.dispose()
      }
    }
  }
}
