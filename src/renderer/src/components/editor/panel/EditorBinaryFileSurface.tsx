import { useTranslate } from '@/i18n/use-translate'
import type { OpenFile } from '@/store/slices/editor/types/open-file'
import { ImageViewer, MediaViewer, PptxViewer } from '../editor-lazy-views'
import type { FileContent, ReloadContentOptions } from '../loading/editor-panel-content-types'
import { ExternalFileChangeBanner } from '../external-changes/ExternalFileChangeBanner'
import { PluginFileTypeSuggestion } from '../plugin-editors/PluginFileTypeSuggestion'
import { PluginEditorSourceFallbackNotice } from '../plugin-editors/PluginEditorNeedsDesktopNotice'
import { BinaryFileDefaultAppButton } from '../document-media/BinaryFileDefaultAppButton'
import { isEditorWritableView } from '../save/queue/editor-save-writer-view'

export function EditorBinaryFileSurface({
  activeFile,
  fileContent,
  viewStateScopeId,
  pdfViewStateKey,
  pdfPreferenceKey,
  reloadContent
}: {
  activeFile: OpenFile
  fileContent: FileContent
  viewStateScopeId: string
  pdfViewStateKey: string
  pdfPreferenceKey: string
  reloadContent: (file: OpenFile, options?: ReloadContentOptions) => void
}): React.JSX.Element {
  const t = useTranslate()
  const lowerPath = activeFile.filePath.toLowerCase()
  const isPresentation = lowerPath.endsWith('.pptx') || lowerPath.endsWith('.ppt')
  if (isPresentation && fileContent.byteSource) {
    return (
      <div className="flex h-full min-h-0 flex-col">
        {activeFile.externalMutation === 'changed' ? (
          <ExternalFileChangeBanner
            file={activeFile}
            currentContent=""
            reloadContent={reloadContent}
            binary
          />
        ) : null}
        <div className="min-h-0 flex-1">
          <PptxViewer
            key={activeFile.id}
            filePath={activeFile.filePath}
            source={fileContent.byteSource}
            pdfViewStateKey={pdfViewStateKey}
            pdfPreferenceKey={pdfPreferenceKey}
          />
        </div>
      </div>
    )
  }
  if (fileContent.mediaUrl && !fileContent.isImage) {
    return (
      <MediaViewer
        key={fileContent.mediaUrl}
        src={fileContent.mediaUrl}
        mimeType={fileContent.mimeType ?? 'video/mp4'}
        filePath={activeFile.filePath}
        playbackCacheKey={pdfViewStateKey}
        source={fileContent.byteSource}
      />
    )
  }
  if (fileContent.isImage) {
    return (
      <div className="flex h-full min-h-0 flex-col">
        {activeFile.externalMutation === 'changed' ? (
          <ExternalFileChangeBanner
            file={activeFile}
            currentContent=""
            reloadContent={reloadContent}
            binary
          />
        ) : null}
        <div className="min-h-0 flex-1">
          <ImageViewer
            content={fileContent.content}
            src={fileContent.mediaUrl}
            byteSize={fileContent.size}
            filePath={activeFile.filePath}
            mimeType={fileContent.mimeType}
            preferenceKey={pdfPreferenceKey}
            scrollCacheKey={pdfViewStateKey}
            focusPane={{ file: activeFile, viewStateId: viewStateScopeId }}
            editFileId={isEditorWritableView(activeFile) ? activeFile.id : null}
          />
        </div>
      </div>
    )
  }
  return (
    <div className="flex h-full flex-col">
      <PluginEditorSourceFallbackNotice fileId={activeFile.id} filePath={activeFile.filePath} />
      <PluginFileTypeSuggestion filePath={activeFile.filePath} />
      <div className="flex flex-1 flex-col items-center justify-center gap-3 text-sm text-muted-foreground">
        {t('auto.components.editor.EditorContent.b9de81ba52', 'Binary file — cannot display')}
        {fileContent.byteSource && (
          <BinaryFileDefaultAppButton key={activeFile.id} source={fileContent.byteSource} />
        )}
      </div>
    </div>
  )
}
