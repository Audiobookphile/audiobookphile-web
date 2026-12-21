'use client'

import { useCallback, useId, useRef, useState } from 'react'
import { useClickOutside } from '@/shared/hooks/useClickOutside'
import { mergeClasses } from '@/shared/lib/merge-classes'
import DropdownMenu, { DropdownMenuItem, DropdownMenuSubitem } from './DropdownMenu'

interface MenuProps {
  items: DropdownMenuItem[]
  trigger: (isOpen: boolean) => React.ReactNode
  onItemClick?: (item: DropdownMenuItem) => void
  onSubitemClick?: (subitem: DropdownMenuSubitem) => void
  className?: string
  menuMaxHeight?: string
  usePortal?: boolean
  highlightSelected?: boolean
  isItemSelected?: (item: DropdownMenuItem) => boolean
}

export default function Menu({
  items,
  trigger,
  onItemClick,
  onSubitemClick,
  className,
  menuMaxHeight = '400px',
  usePortal = true,
  highlightSelected = false,
  isItemSelected,
}: MenuProps) {
  const [showMenu, setShowMenu] = useState(false)
  const [focusedIndex, setFocusedIndex] = useState(-1)
  const [focusedSubIndex, setFocusedSubIndex] = useState(-1)
  const [openSubmenuIndex, setOpenSubmenuIndex] = useState<number | null>(null)

  const triggerRef = useRef<HTMLDivElement>(null)
  const menuRef = useRef<HTMLUListElement>(null)
  const id = useId()

  const closeMenu = useCallback(() => {
    setShowMenu(false)
    setFocusedIndex(-1)
    setFocusedSubIndex(-1)
    setOpenSubmenuIndex(null)
  }, [])

  useClickOutside(menuRef, triggerRef, closeMenu)

  const toggleMenu = () => {
    if (showMenu) {
      closeMenu()
    } else {
      // Opening from the trigger focuses the first item so a keyboard user
      // lands in the menu rather than on a list with nothing selected.
      setShowMenu(true)
      setFocusedIndex(0)
    }
  }

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault()
      if (!showMenu) {
        setShowMenu(true)
        setFocusedIndex(0)
      } else {
        setFocusedIndex((prev) => (prev < items.length - 1 ? prev + 1 : prev))
      }
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      if (!showMenu) {
        setShowMenu(true)
        setFocusedIndex(items.length - 1)
      } else {
        setFocusedIndex((prev) => (prev > 0 ? prev - 1 : prev))
      }
    } else if (e.key === 'Escape') {
      closeMenu()
    } else if ((e.key === 'Enter' || e.key === ' ') && showMenu && focusedIndex >= 0) {
      // Only intercept when an item is focused: the trigger renders a native
      // <button>, so Enter/Space on it already toggles the menu through the
      // click event. Intercepting both opened and closed it in one keypress.
      e.preventDefault()
      const item = items[focusedIndex]
      if (item.type !== 'divider') {
        item.onClick?.()
        onItemClick?.(item)
        if (!item.keepOpen) closeMenu()
      }
    }
  }

  return (
    <div className={mergeClasses('relative w-fit', className)}>
      {/* A plain wrapper, not a role="button": the trigger renders a real
          <button> (Btn / IconBtn) which now owns the accessible name, the
          aria-haspopup/aria-expanded state and keyboard activation. A
          role="button" div around a native button is an interactive control
          nested inside another, which breaks screen-reader focus order. */}
      <div ref={triggerRef} onClick={toggleMenu} onKeyDown={handleKeyDown} className="cursor-pointer">
        {trigger(showMenu)}
      </div>

      <DropdownMenu
        showMenu={showMenu}
        items={items}
        focusedIndex={focusedIndex}
        focusedSubIndex={focusedSubIndex}
        openSubmenuIndex={openSubmenuIndex}
        dropdownId={id}
        onItemClick={(item) => {
          if (item.type !== 'divider') {
            onItemClick?.(item)
            if (!item.keepOpen) closeMenu()
          }
        }}
        onSubitemClick={(subitem) => {
          onSubitemClick?.(subitem)
          closeMenu()
        }}
        onOpenSubmenu={setOpenSubmenuIndex}
        onCloseSubmenu={() => setOpenSubmenuIndex(null)}
        menuMaxHeight={menuMaxHeight}
        usePortal={usePortal}
        triggerRef={triggerRef as React.RefObject<HTMLElement>}
        highlightSelected={highlightSelected}
        isItemSelected={isItemSelected}
        ref={menuRef}
      />
    </div>
  )
}
