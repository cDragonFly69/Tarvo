export const CODE_PROJECT_SIDEBAR_TOGGLE_EVENT = 'tavro:code-project-sidebar-toggle'

export function requestCodeProjectSidebarToggle(): void {
  window.dispatchEvent(new Event(CODE_PROJECT_SIDEBAR_TOGGLE_EVENT))
}
