'use client'

import { useCallback, useEffect, useMemo, useState, useTransition } from 'react'
import {
  deleteLibraryItemAction,
  getExpandedLibraryItemAction,
  removeFromContinueListeningAction,
  rescanLibraryItemAction,
  sendEbookToDeviceAction,
  toggleFinishedAction,
} from '@/features/player/actions/mediaActions'
import { useMediaContext } from '@/features/player/contexts/MediaContext'
import type { PlayerHandlerControls } from '@/features/player/hooks/usePlayerHandler'
import { usePlayLibraryItem } from '@/features/player/hooks/usePlayLibraryItem'
import { useGlobalToast } from '@/shared/contexts/ToastContext'
import { useUser } from '@/shared/contexts/UserContext'
import { useTypeSafeTranslations } from '@/shared/hooks/useTypeSafeTranslations'
import { downloadLibraryItem } from '@/shared/lib/download'
import { buildLibraryItemUrl, copyTextToClipboard } from '@/shared/lib/item-links'
import type { ConfirmState } from '@/shared/widgets/ConfirmDialog'
import type { EReaderDevice, LibraryItem, MediaItemShare, MediaProgress, PodcastEpisode } from '@/types/api'
import { MediaCardMoreMenuItem } from './MediaCardMoreMenu'

interface UseMediaCardActionsProps {
  libraryItem: LibraryItem
  media: LibraryItem['media']
  title: string
  author: string | null
  episodeForQueue: PodcastEpisode | null
  mediaProgress: MediaProgress | null | undefined
  itemIsFinished: boolean
  userProgressPercent: number
  isPodcast: boolean
  ereaderDevices: EReaderDevice[]
  continueListeningShelf: boolean
  libraryItemIdStreaming: string | null
  isStreaming: (libraryItemId: string, episodeId: string | null) => boolean
  isStreamingFromDifferentLib: boolean
  isQueued: boolean
  initialShare?: MediaItemShare | null
  onShareChange?: (share: MediaItemShare | null) => void
  onDeleteSuccess?: () => void
  /** Invoked for the Match menu action. Host owns modal state (card, page, bookshelf, etc.). */
  onOpenMatch?: () => void
  playerControls: PlayerHandlerControls
}

export function useMediaCardActions({
  libraryItem,
  media,
  title,
  author,
  episodeForQueue,
  mediaProgress,
  itemIsFinished,
  userProgressPercent,
  isPodcast,
  ereaderDevices,
  continueListeningShelf,
  libraryItemIdStreaming,
  isStreaming,
  isStreamingFromDifferentLib,
  isQueued,
  initialShare = null,
  onShareChange,
  onDeleteSuccess,
  onOpenMatch,
  playerControls,
}: UseMediaCardActionsProps) {
  const t = useTypeSafeTranslations()
  const { userCanUpdate, userCanDelete, userCanDownload, userIsAdminOrUp } = useUser()
  const { showToast } = useGlobalToast()
  const { addItemToQueue, playNext, removeItemFromQueue } = useMediaContext()
  const [processing, setProcessing] = useState(false)
  const [isPending, startTransition] = useTransition()
  const [confirmState, setConfirmState] = useState<ConfirmState | null>(null)
  const [rssFeedModalOpen, setRssFeedModalOpen] = useState(false)
  const [shareModalOpen, setShareModalOpen] = useState(false)
  const [collectionsModalOpen, setCollectionsModalOpen] = useState(false)
  const [playlistsModalOpen, setPlaylistsModalOpen] = useState(false)
  const [mediaItemShare, setMediaItemShare] = useState<MediaItemShare | null>(initialShare)
  const rssFeed = libraryItem.rssFeed ?? null
  const showRssFeedButton = userIsAdminOrUp || rssFeed != null

  const { play: playLibraryItem } = usePlayLibraryItem({
    libraryItem,
    episode: episodeForQueue,
    playerControls,
  })

  useEffect(() => {
    setMediaItemShare(initialShare)
  }, [initialShare])

  const handlePlay = useCallback(() => {
    // Shared entry point: toggles pause when the item is already the active
    // stream, otherwise fetches the expanded item (the shelf projection omits
    // audio_files) and starts playback. Previously duplicated here and stubbed
    // out on the detail page's cover overlay.
    playLibraryItem()
  }, [playLibraryItem])

  const handleReadEBook = useCallback(() => {
    startTransition(async () => {
      try {
        setProcessing(true)
        await getExpandedLibraryItemAction(libraryItem.id)
        showToast('E-reader is not implemented yet.', { type: 'info' })
      } catch (error) {
        console.error('Failed to load library item for e-reader', error)
        showToast('Failed to load item for e-reader.', { type: 'error' })
      } finally {
        setProcessing(false)
      }
    })
  }, [libraryItem.id, showToast])

  const toggleFinished = useCallback(
    (confirmed: boolean) => {
      if (!itemIsFinished && userProgressPercent > 0 && !confirmed) {
        setConfirmState({
          isOpen: true,
          message: t('MessageConfirmMarkItemFinished', { 0: title }),
          yesButtonText: t('ButtonYes'),
          yesButtonClassName: 'bg-success',
          onConfirm: () => {
            toggleFinished(true)
            setConfirmState(null)
          },
        })
        return
      }

      startTransition(async () => {
        try {
          setProcessing(true)
          await toggleFinishedAction(libraryItem.id, {
            isFinished: !itemIsFinished,
            episodeId: episodeForQueue?.id,
          })
        } catch (error) {
          console.error('Failed to toggle finished', error)
          showToast(!itemIsFinished ? t('ToastItemMarkedAsFinishedFailed') : t('ToastItemMarkedAsNotFinishedFailed'), {
            type: 'error',
          })
        } finally {
          setProcessing(false)
        }
      })
    },
    [episodeForQueue, itemIsFinished, libraryItem.id, showToast, t, title, userProgressPercent]
  )

  const dispatchMoreAction = useCallback(
    (action: string, data?: Record<string, string>) => {
      if (action === 'playNext') {
        const queueItem = {
          libraryItemId: libraryItem.id,
          libraryId: libraryItem.libraryId,
          episodeId: episodeForQueue ? episodeForQueue.id : null,
          title: episodeForQueue ? episodeForQueue.title : title,
          subtitle: episodeForQueue ? title : author || '',
          caption: '',
          duration: episodeForQueue?.audioFile?.duration ?? (media as { duration?: number }).duration ?? null,
          coverPath: (media as { coverPath?: string }).coverPath ?? null,
        }
        playNext(queueItem)
        showToast(t('ToastItemAddedToPlayNext', { 0: queueItem.title }), { type: 'success' })
      } else if (action === 'addToQueue') {
        const queueItem = {
          libraryItemId: libraryItem.id,
          libraryId: libraryItem.libraryId,
          episodeId: episodeForQueue ? episodeForQueue.id : null,
          title: episodeForQueue ? episodeForQueue.title : title,
          subtitle: episodeForQueue ? title : author || '',
          caption: '',
          duration: episodeForQueue?.audioFile?.duration ?? (media as { duration?: number }).duration ?? null,
          coverPath: (media as { coverPath?: string }).coverPath ?? null,
        }
        addItemToQueue(queueItem)
      } else if (action === 'removeFromQueue') {
        const episodeId = episodeForQueue ? episodeForQueue.id : null
        removeItemFromQueue({ libraryItemId: libraryItem.id, episodeId })
      } else if (action === 'openCollections') {
        setCollectionsModalOpen(true)
      } else if (action === 'openPlaylists') {
        setPlaylistsModalOpen(true)
      } else if (action === 'openShare') {
        setShareModalOpen(true)
      } else if (action === 'copyLink') {
        // The clipboard write is asynchronous and can be refused (insecure
        // context, denied permission), so the toast reports what actually
        // happened instead of assuming the copy landed.
        const link = buildLibraryItemUrl({ libraryId: libraryItem.libraryId, itemId: libraryItem.id })
        startTransition(async () => {
          const copied = await copyTextToClipboard(link)
          showToast(copied ? t('ToastCopiedLink') : t('ToastCopyLinkFailed'), {
            type: copied ? 'success' : 'error',
          })
        })
      } else if (action === 'openRssFeed') {
        setRssFeedModalOpen(true)
      } else if (action === 'showMatchModal') {
        onOpenMatch?.()
      } else if (action === 'download') {
        downloadLibraryItem(libraryItem.id)
      } else if (action === 'sendToDevice') {
        const deviceName = data?.deviceName
        if (!deviceName) return
        setConfirmState({
          isOpen: true,
          message: t('MessageConfirmSendEbookToDevice', {
            0: (media as { ebookFormat?: string }).ebookFormat || '',
            1: title,
            2: deviceName,
          }),
          yesButtonText: t('ButtonYes'),
          yesButtonClassName: 'bg-success',
          onConfirm: () => {
            setConfirmState(null)
            startTransition(async () => {
              try {
                setProcessing(true)
                await sendEbookToDeviceAction({ libraryItemId: libraryItem.id, deviceName })
                showToast(t('ToastSendEbookToDeviceSuccess', { 0: deviceName }), { type: 'success' })
              } catch (error) {
                console.error('Failed to send ebook to device', error)
                showToast(t('ToastSendEbookToDeviceFailed'), { type: 'error' })
              } finally {
                setProcessing(false)
              }
            })
          },
        })
      } else if (action === 'toggleFinished') {
        toggleFinished(false)
      } else if (action === 'rescan') {
        startTransition(async () => {
          try {
            setProcessing(true)
            const result = await rescanLibraryItemAction(libraryItem.id)
            const outcome = (result as { result?: string })?.result
            if (!outcome) {
              showToast('Rescan failed.', { type: 'error' })
            } else if (outcome === 'UPDATED') {
              showToast(t('ToastRescanUpdated'), { type: 'success' })
            } else if (outcome === 'UPTODATE') {
              showToast(t('ToastRescanUpToDate'), { type: 'success' })
            } else if (outcome === 'REMOVED') {
              showToast(t('ToastRescanRemoved'), { type: 'error' })
            }
          } catch (error) {
            console.error('Failed to rescan library item', error)
            showToast(t('ToastScanFailed'), { type: 'error' })
          } finally {
            setProcessing(false)
          }
        })
      } else if (action === 'removeFromContinueListening') {
        const progressId = mediaProgress?.id
        if (!progressId) return
        startTransition(async () => {
          try {
            setProcessing(true)
            await removeFromContinueListeningAction(progressId)
          } catch (error) {
            console.error('Failed to remove from continue listening', error)
            showToast(t('ToastFailedToUpdate'), { type: 'error' })
          } finally {
            setProcessing(false)
          }
        })
      } else if (action === 'deleteLibraryItem') {
        setConfirmState({
          isOpen: true,
          message: t('MessageConfirmDeleteLibraryItem'),
          checkboxLabel: t('LabelDeleteFromFileSystemCheckbox'),
          yesButtonText: t('ButtonDelete'),
          yesButtonClassName: 'bg-error',
          onConfirm: (hardDeleteChecked?: boolean) => {
            setConfirmState(null)
            const hardDelete = !!hardDeleteChecked

            startTransition(async () => {
              try {
                setProcessing(true)
                const result = await deleteLibraryItemAction(libraryItem.id, hardDelete)
                if (result.storageCleanup === 'pending') {
                  showToast(t('ToastItemDeletedFilesPending'), { type: 'warning' })
                } else {
                  showToast(t('ToastItemDeletedSuccess'), { type: 'success' })
                }
                onDeleteSuccess?.()
              } catch (error) {
                console.error('Failed to delete item', error)
                showToast(t('ToastItemDeletedFailed'), { type: 'error' })
              } finally {
                setProcessing(false)
              }
            })
          },
        })
      }
    },
    [
      addItemToQueue,
      playNext,
      author,
      episodeForQueue,
      libraryItem.id,
      libraryItem.libraryId,
      media,
      mediaProgress,
      removeItemFromQueue,
      showToast,
      t,
      title,
      toggleFinished,
      onDeleteSuccess,
      onOpenMatch,
    ]
  )

  const handleMoreAction = useCallback(
    (action: string, data?: Record<string, string>) => {
      // Belt & braces: every branch of dispatchMoreAction handles its own
      // async errors, but a synchronous throw here would escape to the app
      // error boundary ("Something went wrong" + dropped page). Catch-all
      // keeps menu actions on the toast path no matter what.
      try {
        dispatchMoreAction(action, data)
      } catch (error) {
        console.error(`Failed to handle menu action "${action}"`, error)
        showToast(t('ToastFailedToUpdate'), { type: 'error' })
      }
    },
    [dispatchMoreAction, showToast, t]
  )

  const moreMenuItems = useMemo<MediaCardMoreMenuItem[]>(() => {
    const items: MediaCardMoreMenuItem[] = []

    if (!isPodcast) {
      items.push({
        text: itemIsFinished ? t('MessageMarkAsNotFinished') : t('MessageMarkAsFinished'),
        func: 'toggleFinished',
      })

      if (userCanUpdate) {
        items.push({
          text: t('LabelAddToCollection'),
          func: 'openCollections',
        })
      }

      if ((media as { duration?: number }).duration) {
        items.push({
          text: t('LabelAddToPlaylist'),
          func: 'openPlaylists',
        })
        if (userIsAdminOrUp) {
          items.push({
            text: t('LabelShare'),
            func: 'openShare',
          })
        }
      }

      items.push({
        text: t('LabelCopyItemLink'),
        func: 'copyLink',
      })

      const ebookFormat = (media as { ebookFormat?: string }).ebookFormat
      if (ebookFormat && ereaderDevices?.length) {
        items.push({
          text: t('LabelSendEbookToDevice'),
          subitems: ereaderDevices.map((device) => ({
            text: device.name,
            func: 'sendToDevice',
            data: { deviceName: device.name },
          })),
        })
      }
    }

    if (userCanUpdate && onOpenMatch && !episodeForQueue) {
      items.push({
        text: t('HeaderMatch'),
        func: 'showMatchModal',
      })
    }

    if (userIsAdminOrUp && !libraryItem.isFile) {
      items.push({
        text: t('ButtonReScan'),
        func: 'rescan',
      })
    }

    if (continueListeningShelf) {
      items.push({
        text: (media as { ebookFormat?: string }).ebookFormat
          ? t('ButtonRemoveFromContinueReading')
          : t('ButtonRemoveFromContinueListening'),
        func: 'removeFromContinueListening',
      })
    }

    if (showRssFeedButton) {
      items.push({
        text: t('LabelOpenRSSFeed'),
        func: 'openRssFeed',
      })
    }

    if (userCanDownload) {
      items.push({
        text: t('LabelDownload'),
        func: 'download',
      })
    }

    if (!isPodcast && libraryItemIdStreaming && !isStreamingFromDifferentLib) {
      if (!isQueued) {
        items.push({
          text: t('ButtonPlayNext'),
          func: 'playNext',
        })
        items.push({
          text: t('ButtonQueueAddItem'),
          func: 'addToQueue',
        })
      } else if (!isStreaming(libraryItem.id, episodeForQueue?.id ?? null)) {
        items.push({
          text: t('ButtonQueueRemoveItem'),
          func: 'removeFromQueue',
        })
      }
    }

    if (userCanDelete) {
      items.push({
        text: t('ButtonDelete'),
        func: 'deleteLibraryItem',
      })
    }

    return items
  }, [
    continueListeningShelf,
    episodeForQueue,
    ereaderDevices,
    isPodcast,
    isQueued,
    isStreaming,
    isStreamingFromDifferentLib,
    itemIsFinished,
    libraryItem.id,
    libraryItem.isFile,
    libraryItemIdStreaming,
    media,
    showRssFeedButton,
    t,
    userCanDelete,
    userCanDownload,
    userCanUpdate,
    userIsAdminOrUp,
    onOpenMatch,
  ])

  const closeConfirm = useCallback(() => {
    setConfirmState(null)
  }, [])

  const closeRssFeedModal = useCallback(() => {
    setRssFeedModalOpen(false)
  }, [])

  const closeShareModal = useCallback(() => {
    setShareModalOpen(false)
  }, [])

  const closeCollectionsModal = useCallback(() => {
    setCollectionsModalOpen(false)
  }, [])

  const closePlaylistsModal = useCallback(() => {
    setPlaylistsModalOpen(false)
  }, [])

  const handleShareChange = useCallback(
    (share: MediaItemShare | null) => {
      setMediaItemShare(share)
      onShareChange?.(share)
    },
    [onShareChange]
  )

  return {
    processing: processing || isPending,
    isPending,
    confirmState,
    rssFeedModalOpen,
    shareModalOpen,
    collectionsModalOpen,
    playlistsModalOpen,
    mediaItemShare,
    closeConfirm,
    closeRssFeedModal,
    closeShareModal,
    closeCollectionsModal,
    closePlaylistsModal,
    handleShareChange,
    handlePlay,
    handleReadEBook,
    handleMoreAction,
    moreMenuItems,
  }
}
