import { ipcMain } from 'electron'
import { createRustFileIoClient } from '../reads/rust-file-io-client'
import { validateFileRangeRequest } from '../../../../shared/file-content/file-range-read'
import { SshHostNotServedError } from '../../../providers/ssh-host-not-served-error'
import { resolveLocalFileRequestPath } from '../access/local-file-access-resolution'
import type { LocalFileAccess } from '../../../../shared/file-access/local-file-access'
import type { FilesystemHandlerContext } from '../filesystem-handler-context'
import { guardWslUncPathAccess } from '../../../wsl/filesystem/wsl-unc-access-gate'

export function registerFilesystemChunkReadHandler({ store }: FilesystemHandlerContext): void {
  ipcMain.handle(
    'fs:readFileChunk',
    async (
      _event,
      args: {
        filePath: string
        connectionId?: string
        access?: LocalFileAccess
        offset: number
        length: number
        wakeWslDistro?: boolean
      }
    ) => {
      validateFileRangeRequest(args.offset, args.length)
      if (args.connectionId) {
        throw new SshHostNotServedError(args.connectionId)
      }
      return guardWslUncPathAccess(
        args.filePath,
        async () =>
          createRustFileIoClient().readFileChunk({
            filePath: await resolveLocalFileRequestPath(args.filePath, args.access, store),
            offset: args.offset,
            length: args.length
          }),
        { wake: args.wakeWslDistro === true }
      )
    }
  )
}
