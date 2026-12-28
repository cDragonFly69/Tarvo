export function lockSidebarResizeDocument(
  cursor: 'col-resize' | 'row-resize',
  existingOverlay: HTMLDivElement | null
): HTMLDivElement {
  document.body.style.cursor = cursor
  document.body.style.userSelect = 'none'
  if (existingOverlay) {
    return existingOverlay
  }
  // A viewport overlay captures mouseup over native plugins such as PDF embeds, preventing a stuck resize.
  const overlay = document.createElement('div')
  overlay.style.position = 'fixed'
  overlay.style.inset = '0'
  overlay.style.zIndex = '2147483647'
  overlay.style.cursor = cursor
  overlay.style.background = 'transparent'
  document.body.appendChild(overlay)
  return overlay
}

export function unlockSidebarResizeDocument(overlay: HTMLDivElement | null): null {
  document.body.style.cursor = ''
  document.body.style.userSelect = ''
  if (overlay && overlay.parentNode) {
    overlay.parentNode.removeChild(overlay)
  }
  return null
}
