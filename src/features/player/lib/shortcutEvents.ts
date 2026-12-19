/**
 * The window event that opens (and closes) the global keyboard shortcuts modal.
 *
 * The name is spelled once here: the modal, the app bar button, the player
 * transport and the hotkey handler all have to agree on it, and a typo in any one
 * of them is a button that silently does nothing. `GlobalShortcutsModal` listens,
 * and every trigger calls `dispatchShortcutsToggle`.
 */
export const SHORTCUTS_TOGGLE_EVENT = 'audiobookphile:toggle-shortcuts'

type EventBus = Pick<Window, 'dispatchEvent'>

/**
 * Ask every mounted shortcuts modal to toggle.
 *
 * Returns `false` when no event bus is available (server render), so callers can
 * stay free of their own `typeof window` guard and the behaviour is testable
 * without a DOM. `CustomEvent` is used rather than `Event` so a listener has a
 * place to read detail from later without changing the event name again.
 */
export function dispatchShortcutsToggle(target?: EventBus): boolean {
  const bus = target ?? (typeof window === 'undefined' ? undefined : window)
  if (!bus) return false
  bus.dispatchEvent(new CustomEvent(SHORTCUTS_TOGGLE_EVENT))
  return true
}
