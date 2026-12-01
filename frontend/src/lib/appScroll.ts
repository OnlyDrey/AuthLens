/**
 * Shared scroll helpers for the persistent-header application shell (.app-scroll-region).
 * Falls back to window scrolling on startup/sign-in screens outside the authenticated shell.
 */
export function getAppScrollContainer(): HTMLElement | null {
  return document.querySelector<HTMLElement>('[data-app-scroll-container="true"]')
}

export function getAppScrollTop(): number {
  const container = getAppScrollContainer()
  return container ? container.scrollTop : window.scrollY
}

export function setAppScrollTop(top: number): void {
  const container = getAppScrollContainer()
  if (container) container.scrollTo({ top })
  else window.scrollTo(0, top)
}
