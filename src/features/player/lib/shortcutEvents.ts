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
 * Returns `false` when there is no event bus (server render), so callers can stay
 * free of their own `typeof window` guard. `CustomEvent` is used rather than
 * `Event` so a listener has a place to read detail from later without changing
 * the event name again.
 *
 * The bus is resolved from the default parameter rather than from `??` inside
 * the body so that `null` means "no bus" and is testable independently of the
 * environment the test happens to run in: Bun's runner has no `window` on one
 * version and does on the next.
 */
export function dispatchShortcutsToggle(
  target: EventBus | null = typeof window === 'undefined' ? null : window
): boolean {
  if (!target) return false
  target.dispatchEvent(new CustomEvent(SHORTCUTS_TOGGLE_EVENT))
  return true
}
