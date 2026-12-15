import type { CodeProjectSession } from './code-project-session'
import { translate } from '@/i18n/i18n'
import {
  assertWorkbenchRelativePath,
  CODE_WORKBENCH_MAX_TEXT_LENGTH,
  isWorkbenchRequest,
  type WorkbenchOperation,
  type WorkbenchOperations,
  type WorkbenchRequest,
  type WorkbenchErrorCode
} from '../../../../shared/code-workbench/workbench-protocol'
import {
  resolveRuntimePath,
  relativePathInsideRoot
} from '../../../../shared/file-access/cross-platform-path'
import {
  getDiskBaselineSignature,
  getWrittenContentDiskSignature
} from '../../../../shared/file-write/disk-baseline-signature'
import { readRuntimeDirectory } from '@/runtime/files/reads/runtime-directory-read'
import { readRuntimeFileContent } from '@/runtime/files/reads/runtime-file-read-client'
import {
  statRuntimePath,
  isMissingRuntimePathError
} from '@/runtime/files/metadata/runtime-file-metadata-client'
import { writeRuntimeFile } from '@/runtime/files/mutations/runtime-file-mutation-client'
import {
  searchRuntimeFiles,
  searchRuntimeFilePaths
} from '@/runtime/files/search/runtime-file-search-client'

class CodeProjectError extends Error {
  constructor(
    message: string,
    readonly code: WorkbenchErrorCode
  ) {
    super(message)
  }
}

function absolutePath(session: CodeProjectSession, path: string): string {
  assertWorkbenchRelativePath(path)
  const absolute = path ? resolveRuntimePath(session.root, path) : session.root
  if (relativePathInsideRoot(session.root, absolute) === null) {
    throw new CodeProjectError(
      translate('codeMode.outsideProject', 'The path is outside the opened project.'),
      'permission'
    )
  }
  return absolute
}

export type ProjectFiles = {
  request<K extends WorkbenchOperation>(
    operation: K,
    args: WorkbenchOperations[K]['args'],
    signal: AbortSignal
  ): Promise<WorkbenchOperations[K]['result']>
}

export function projectFiles(session: CodeProjectSession): ProjectFiles {
  return {
    async request<K extends WorkbenchOperation>(
      operation: K,
      args: WorkbenchOperations[K]['args'],
      signal: AbortSignal
    ) {
      const request = { type: 'request', id: 1, operation, args }
      if (!isWorkbenchRequest(request)) {
        throw new Error(
          translate('codeMode.invalidRequest', 'Check the path, search or file size.')
        )
      }
      const result = await executeProjectRequest(session, request, signal)
      signal.throwIfAborted()
      session.assertCurrent()
      return result as WorkbenchOperations[K]['result']
    }
  }
}

async function executeProjectRequest(
  session: CodeProjectSession,
  request: WorkbenchRequest,
  signal: AbortSignal
): Promise<unknown> {
  session.assertCurrent()
  signal.throwIfAborted()
  const { context } = session
  switch (request.operation) {
    case 'stat':
      return statRuntimePath(context, absolutePath(session, request.args.path))
    case 'readDirectory':
      return readRuntimeDirectory(context, absolutePath(session, request.args.path), {
        followSymlinks: false
      })
    case 'readFile': {
      const file = await readRuntimeFileContent({
        ...context,
        worktreeId: session.worktreeId,
        filePath: absolutePath(session, request.args.path),
        relativePath: request.args.path
      })
      if (file.isBinary || file.readOnly || file.content.length > CODE_WORKBENCH_MAX_TEXT_LENGTH) {
        throw new CodeProjectError(
          translate(
            'codeMode.unsupportedFile',
            'Code mode supports writable UTF-8 text up to 8 million characters. Open this file in Tavro mode.'
          ),
          'permission'
        )
      }
      session.assertCurrent()
      return { content: file.content, signature: getDiskBaselineSignature(file.content) }
    }
    case 'writeFile': {
      const { path, content, signature } = request.args
      const result = await writeRuntimeFile(
        context,
        absolutePath(session, path),
        content,
        undefined,
        { expectedSignature: signature, requireLosslessUtf8: true },
        () => {
          signal.throwIfAborted()
          session.assertCurrent()
        }
      )
      if (!result.ok) {
        throw new CodeProjectError(
          result.diskConflict === 'not-utf8'
            ? translate(
                'codeMode.encodingConflict',
                'The file is not lossless UTF-8 text. Nothing was written.'
              )
            : translate(
                'codeMode.diskConflict',
                'The file was changed on disk. Your edits are preserved; compare the latest content before saving.'
              ),
          'conflict'
        )
      }
      return { signature: getWrittenContentDiskSignature(content) }
    }
    case 'searchText': {
      const {
        query,
        caseSensitive,
        wholeWord,
        useRegex,
        includePattern,
        excludePattern,
        maxResults
      } = request.args
      return searchRuntimeFiles(
        context,
        {
          rootPath: session.root,
          query,
          caseSensitive,
          wholeWord,
          useRegex,
          includePattern,
          excludePattern,
          maxResults
        },
        signal
      )
    }
    case 'searchFiles': {
      const { query, limit } = request.args
      if (context.target.kind === 'environment' || context.connectionId) {
        return searchRuntimeFilePaths(context, { query, limit, signal })
      }
      const files = await window.api.fs.listFiles({
        rootPath: session.root,
        nameFilter: query,
        maxResults: limit + 1,
        includeIgnored: false
      })
      return { files: files.slice(0, limit), truncated: files.length > limit }
    }
  }
}

export function projectRequestError(error: unknown): { message: string; code: WorkbenchErrorCode } {
  return {
    message: error instanceof Error ? error.message : String(error),
    code:
      error instanceof CodeProjectError
        ? error.code
        : isMissingRuntimePathError(error)
          ? 'not-found'
          : 'unavailable'
  }
}
