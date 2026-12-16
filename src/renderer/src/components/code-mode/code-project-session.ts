import { create } from 'zustand'
import { toast } from 'sonner'
import { useAppStore } from '@/store'
import { translate } from '@/i18n/i18n'
import { selectKnownWorktreeById } from '@/store/workspaces/selection/known-worktree-selection'
import { getEditorFileOperationContext } from '@/lib/editor/file-operations/editor-file-operation-owner'
import {
  captureEditorFileOperationProvenance,
  assertEditorFileOperationCurrent
} from '@/lib/editor/file-operations/editor-file-operation-provenance'
import { createNonSecureContextUuid } from '../../../../shared/identifiers/non-secure-context-uuid'
import {
  getRuntimePathBasename,
  relativePathInsideRoot
} from '../../../../shared/file-access/cross-platform-path'
import type { ExecutionHostId } from '../../../../shared/execution-host/execution-host'
import {
  selectWorktreesByRepo,
  selectDetectedWorktreesByRepo
} from '@/store/workspaces/catalog/workspace-record-fields'
import type { RuntimeFileOperationArgs } from '@/runtime/files/runtime-file-client-types'
import { showCodeDraftWarning } from './code-draft-feedback'
import { selectCodeFolderWorktree } from './code-folder-worktree'
import { revealAddedProject } from '../sidebar/worktree-list/controls/project-filter-reveal'
import { revealWorkspaceFilters } from '../sidebar/worktree-list/listing/use-filters'

export type CodeProjectSession = {
  id: string
  name: string
  root: string
  worktreeId: string
  executionHostId: ExecutionHostId
  source: 'workspace' | 'folder'
  context: RuntimeFileOperationArgs
  assertCurrent: () => void
}

type CodeModeState = {
  session: CodeProjectSession | null
  visible: boolean
  dirtyCount: number | null
  dirtyFiles: string[]
  latestPath: string | null
  openingFolder: boolean
  switchingProject: boolean
  conversationsOpen: boolean
  editorRatio: number
  conversationDock: { sessionId: string; element: HTMLDivElement; visible: boolean } | null
}

export const useCodeMode = create<CodeModeState>(() => ({
  session: null,
  visible: false,
  dirtyCount: 0,
  dirtyFiles: [],
  latestPath: null,
  openingFolder: false,
  switchingProject: false,
  conversationsOpen: false,
  editorRatio: 0.62,
  conversationDock: null
}))

export function activateCodeWorkspace(session: CodeProjectSession): void {
  session.assertCurrent()
  const state = useAppStore.getState()
  state.setActiveWorktree(session.worktreeId, session.executionHostId)
  state.setActiveView('terminal')
}

export function openCurrentCodeProject(): void {
  const state = useAppStore.getState()
  const worktree = selectKnownWorktreeById(
    state,
    state.activeWorktreeId,
    state.activeWorkspaceExecutionHostId ?? undefined
  )
  if (!worktree) {
    void openCodeFolder()
    return
  }
  void openCodeProject(worktree.id, worktree.path, 'workspace', worktree.hostId)
}

export function toggleCodeMode(): void {
  const current = useCodeMode.getState()
  if (current.visible) {
    useCodeMode.setState({ visible: false })
  } else if (
    current.session?.source === 'folder' &&
    current.session.worktreeId === useAppStore.getState().activeWorktreeId &&
    current.session.executionHostId === useAppStore.getState().activeWorkspaceExecutionHostId
  ) {
    void openCodeProject(
      current.session.worktreeId,
      current.session.root,
      'folder',
      current.session.executionHostId
    )
  } else {
    openCurrentCodeProject()
  }
}

function canReplaceCodeProject(): boolean {
  if (useCodeMode.getState().switchingProject) {
    return false
  }
  if (useCodeMode.getState().dirtyCount === 0) {
    return true
  }
  useCodeMode.setState({ visible: true })
  showCodeDraftWarning(
    useCodeMode.getState(),
    translate(
      'codeMode.unsavedSwitch',
      'Save or revert your Code mode edits before opening another project.'
    )
  )
  return false
}

export async function openCodeFolder(pathFromWorkbench?: string): Promise<void> {
  if (useCodeMode.getState().openingFolder || !canReplaceCodeProject()) {
    return
  }
  useCodeMode.setState({ openingFolder: true })
  try {
    const session = useCodeMode.getState().session
    const path =
      pathFromWorkbench ??
      (await window.api.repos.pickFolder(
        session?.context.target.kind === 'local' && !session.context.connectionId
          ? session.root
          : undefined
      ))
    if (!path || !canReplaceCodeProject()) {
      return
    }
    const result = await window.api.repos.add({ path, kind: 'auto' })
    if ('error' in result) {
      throw new Error(result.error)
    }
    await useAppStore.getState().fetchRepos({ runtimeEnvironmentId: null, throwOnError: true })
    const loaded = await useAppStore.getState().fetchWorktrees(result.repo.id, {
      executionHostId: 'local',
      forceFresh: true,
      requireAuthoritative: true
    })
    if (!loaded || !result.selectedPath) {
      throw new Error(
        translate('codeMode.folderUnavailable', 'The selected folder could not be loaded.')
      )
    }
    const state = useAppStore.getState()
    const worktree = selectCodeFolderWorktree(
      [
        ...(selectWorktreesByRepo(state)[result.repo.id] ?? []),
        ...(selectDetectedWorktreesByRepo(state)[result.repo.id]?.worktrees ?? [])
      ],
      result.selectedPath,
      result.repo.kind === 'folder'
    )
    if (!worktree) {
      throw new Error(
        translate('codeMode.folderUnavailable', 'The selected folder could not be loaded.')
      )
    }
    revealAddedProject(state, result.repo.id, 'local')
    revealWorkspaceFilters(worktree)
    await openCodeProject(worktree.id, worktree.path, 'folder', 'local')
    if (useCodeMode.getState().session?.worktreeId === worktree.id) {
      state.revealWorktreeInSidebar(worktree.id, { executionHostId: 'local', behavior: 'auto' })
    }
  } catch (error) {
    toast.error(error instanceof Error ? error.message : String(error))
  } finally {
    useCodeMode.setState({ openingFolder: false })
  }
}

async function openCodeProject(
  worktreeId: string,
  root: string,
  source: CodeProjectSession['source'],
  executionHostId?: ExecutionHostId
): Promise<void> {
  let switching = false
  try {
    const state = useAppStore.getState()
    const worktree = selectKnownWorktreeById(state, worktreeId, executionHostId)
    if (!worktree || relativePathInsideRoot(worktree.path, root) === null) {
      throw new Error(
        translate('codeMode.folderUnavailable', 'The selected folder could not be loaded.')
      )
    }
    const provenance = captureEditorFileOperationProvenance(
      state,
      worktree.id,
      undefined,
      false,
      executionHostId
    )
    const context = {
      ...getEditorFileOperationContext(
        state,
        { worktreeId: worktree.id, operationProvenance: provenance },
        worktree.path
      ),
      expectedEnvironmentPairingRevision: provenance.generation.runtimePairingRevision
    }
    const current = useCodeMode.getState()
    if (
      current.session?.worktreeId === worktree.id &&
      current.session.root === root &&
      JSON.stringify(current.session.context) === JSON.stringify(context)
    ) {
      activateCodeWorkspace(current.session)
      useCodeMode.setState({
        visible: true,
        session:
          current.session.source === source ? current.session : { ...current.session, source }
      })
      return
    }
    if (!canReplaceCodeProject()) {
      return
    }
    const assertCurrent = (): void => {
      const live = useAppStore.getState()
      assertEditorFileOperationCurrent(live, worktree.id, provenance)
      const row = selectKnownWorktreeById(
        live,
        worktree.id,
        provenance.generation.route.executionHostId ?? undefined
      )
      if (row?.path !== worktree.path) {
        throw new Error(
          translate(
            'codeMode.projectChanged',
            'The project path has changed. Open the project again.'
          )
        )
      }
    }
    switching = true
    useCodeMode.setState({ switchingProject: true })

    assertCurrent()
    useCodeMode.setState({
      session: {
        id: createNonSecureContextUuid(),
        name:
          source === 'folder' && worktree.isMainWorktree && worktree.displayName
            ? worktree.displayName
            : getRuntimePathBasename(root),
        root,
        worktreeId: worktree.id,
        executionHostId: provenance.generation.route.executionHostId!,
        source,
        context,
        assertCurrent
      },
      visible: true,
      dirtyCount: 0,
      dirtyFiles: [],
      latestPath: null
    })
    activateCodeWorkspace(useCodeMode.getState().session!)
  } catch (error) {
    toast.error(error instanceof Error ? error.message : String(error))
  } finally {
    if (switching) {
      useCodeMode.setState({ switchingProject: false })
    }
  }
}
