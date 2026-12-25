import { useEffect, useState } from 'react'
import { GitPipelineTrigger } from './GitPipelineTrigger'

function previewPath(): string | null {
  const hash = window.location.hash
  if (!hash.startsWith('#git-pipeline-preview')) {
    return null
  }
  const query = hash.slice(hash.indexOf('?') + 1)
  const path = new URLSearchParams(hash.includes('?') ? query : '').get('path')
  return path && path.length > 0 ? path : null
}

/** Real popover mounted from a location hash so an Electron session can open it without a saved workspace. */
export function GitPipelinePreviewHost(): React.JSX.Element | null {
  const [path, setPath] = useState<string | null>(() =>
    typeof window === 'undefined' ? null : previewPath()
  )
  useEffect(() => {
    const read = (): void => setPath(previewPath())
    window.addEventListener('hashchange', read)
    return () => window.removeEventListener('hashchange', read)
  }, [])
  if (!path) {
    return null
  }
  return (
    <div className="pointer-events-auto fixed bottom-6 left-1/2 z-[70] -translate-x-1/2">
      <GitPipelineTrigger worktreePath={path} />
    </div>
  )
}
