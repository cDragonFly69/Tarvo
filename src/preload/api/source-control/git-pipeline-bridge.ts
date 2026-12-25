import { ipcRenderer } from 'electron'
import type { GitPipelineSnapshot } from '../../../shared/git/pipeline/git-pipeline-types'

export const gitPipelineBridge = {
  getPipelineSnapshot: (args: {
    worktreePath: string
    changeLimit?: number
    commitLimit?: number
  }): Promise<GitPipelineSnapshot> => ipcRenderer.invoke('git:getPipelineSnapshot', args)
}
