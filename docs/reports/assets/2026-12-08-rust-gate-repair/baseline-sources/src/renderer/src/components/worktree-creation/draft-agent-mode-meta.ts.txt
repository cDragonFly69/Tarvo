import type React from 'react'
import { Folder, GitBranchPlus, GitFork, MessageSquarePlus, Users } from 'lucide-react'
import type { AgentLaunchCodeMode } from '../../../../shared/workspace/creation/agent-launch-code-mode'

export type DraftAgentModeMeta = {
  id: AgentLaunchCodeMode
  title: string
  summary: string
  icon: React.ComponentType<{ className?: string }>
}

export function getDraftAgentModeMeta(
  mode: AgentLaunchCodeMode,
  repoIsGit: boolean
): DraftAgentModeMeta {
  switch (mode) {
    case 'current-workspace':
      return {
        id: mode,
        title: '继续当前任务',
        summary: repoIsGit
          ? '在当前工作区开新会话，共用代码和分支'
          : '在当前工作区开新会话，共用当前目录内容',
        icon: MessageSquarePlus
      }
    case 'new-independent-task':
      return {
        id: mode,
        title: '开始独立任务',
        summary: repoIsGit
          ? '先写需求草稿，首次发送时创建新分支和工作树'
          : '先写需求草稿，首次发送时创建文件夹工作区',
        icon: repoIsGit ? GitBranchPlus : Folder
      }
    case 'join-workspace':
      return {
        id: mode,
        title: '加入任务协作',
        summary: '把新智能体加入选定的已有工作区',
        icon: Users
      }
    case 'new-child-workspace':
      return {
        id: mode,
        title: '独立子工作区',
        summary: '从父工作区拉出独立方案，完成后审查并合并',
        icon: GitFork
      }
  }
}
