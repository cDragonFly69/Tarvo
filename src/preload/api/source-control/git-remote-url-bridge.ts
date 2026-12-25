import { ipcRenderer } from 'electron'

export const gitRemoteUrlBridge = {
  remoteFileUrl: (args: {
    worktreePath: string
    relativePath: string
    line: number
    endLine?: number
    connectionId?: string
  }): Promise<string | null> => ipcRenderer.invoke('git:remoteFileUrl', args),
  remoteCommitUrl: (args: {
    worktreePath: string
    sha: string
    connectionId?: string
  }): Promise<string | null> => ipcRenderer.invoke('git:remoteCommitUrl', args)
}
