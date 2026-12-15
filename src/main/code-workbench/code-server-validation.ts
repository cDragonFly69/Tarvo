import { realpath, stat } from 'node:fs/promises'
import { isAbsolute, relative, resolve, sep } from 'node:path'
import type {
  CodeServerCommand,
  CodeServerOpenRequest
} from '../../shared/code-workbench/code-server-api'
import { worktreeIdsEqual } from '../../shared/worktree/id'
import {
  rustIsCodeWorkspaceNavigation,
  rustParseCodeServerCommand,
  rustParseCodeServerOpenRequest,
  rustValidateCodeSessionId
} from './rust-code-workbench-client'

export type CodeWorkspaceTarget = {
  worktree: { id: string; path: string; hostId?: string }
  executionHostId: string
}

export function isCodeServerRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value)
}

export function codeSessionId(value: unknown): string {
  return rustValidateCodeSessionId(value)
}

export function parseCodeServerOpenRequest(value: unknown): CodeServerOpenRequest {
  return rustParseCodeServerOpenRequest(value)
}

export function pathInsideCodeWorkspace(root: string, candidate: string): boolean {
  const path = relative(root, candidate)
  return path === '' || (!isAbsolute(path) && path !== '..' && !path.startsWith(`..${sep}`))
}

export async function authorizeCodeServerWorkspace(
  input: CodeServerOpenRequest,
  resolveTarget: (selector: string) => Promise<CodeWorkspaceTarget>
): Promise<CodeServerOpenRequest> {
  const target = await resolveTarget(`id:${input.worktreeId}`)
  if (
    target.executionHostId !== 'local' ||
    (target.worktree.hostId && target.worktree.hostId !== 'local') ||
    !worktreeIdsEqual(target.worktree.id, input.worktreeId) ||
    !pathInsideCodeWorkspace(resolve(target.worktree.path), resolve(input.root))
  ) {
    throw new Error('The Code workspace no longer belongs to this computer.')
  }
  const [catalogRoot, root] = await Promise.all([
    realpath(target.worktree.path),
    realpath(input.root)
  ])
  if (!pathInsideCodeWorkspace(catalogRoot, root) || !(await stat(root)).isDirectory()) {
    throw new Error('The Code folder is outside its registered workspace.')
  }
  return { ...input, root }
}

export function parseCodeServerCommand(value: unknown): CodeServerCommand {
  return rustParseCodeServerCommand(value)
}

export function isCodeWorkspaceNavigation(url: string, origin: string, root: string): boolean {
  return rustIsCodeWorkspaceNavigation(url, origin, root)
}
