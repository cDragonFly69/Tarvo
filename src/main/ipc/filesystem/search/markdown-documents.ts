import { resolveBundledRipgrepWslRouting } from '../../../ripgrep/bundled-ripgrep-wsl-routing'
import type { MarkdownDocument } from '../../../../shared/file-listing/file-document'
import {
  MARKDOWN_DOCUMENT_LISTING_ARGS,
  runRustWorkspaceMarkdownListing
} from './rust-workspace-markdown-listing'

export async function listMarkdownDocuments(
  rootPath: string,
  options: { wslDistro?: string; signal?: AbortSignal } = {}
): Promise<MarkdownDocument[]> {
  options.signal?.throwIfAborted()
  const { wslDistro, wslDistroForOutput: distro } = resolveBundledRipgrepWslRouting(
    rootPath,
    options.wslDistro
  )
  return runRustWorkspaceMarkdownListing({
    rootPath,
    rgArgs: MARKDOWN_DOCUMENT_LISTING_ARGS,
    wslDistro,
    wslDistroForOutput: distro,
    allowPartialListing: true,
    signal: options.signal
  })
}
