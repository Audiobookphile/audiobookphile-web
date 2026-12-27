'use client'

import { useParams, useRouter } from 'next/navigation'
import { useId, useMemo, useState } from 'react'
import { useCardSize } from '@/features/library/contexts/CardSizeContext'
import { useBookCoverAspectRatio } from '@/features/library/contexts/LibraryContext'
import { useTypeSafeTranslations } from '@/shared/hooks/useTypeSafeTranslations'
import { getPlaceholderCoverUrl } from '@/shared/lib/coverUtils'
import { computeProgress } from '@/shared/lib/mediaProgress'
import MediaCardCover from '@/shared/widgets/media-card/MediaCardCover'
import MediaCardOverlay from '@/shared/widgets/media-card/MediaCardOverlay'
import { BookshelfView } from '@/types/api'
import { MediaCardProps } from './MediaCard'
import Modal from '@/shared/modals/Modal'
import MediaCardDetailView from './MediaCardDetailView'
import MediaCardFrame from './MediaCardFrame'

export type CollapsedSeriesCardProps = Omit<MediaCardProps, 'userPermissions' | 'ereaderDevices'> & {
  /**
   * Precomputed aggregate series progress for the collapsed row (0–1).
   */
  seriesProgressPercent?: number
}

export default function CollapsedSeriesCard(props: CollapsedSeriesCardProps) {
  const {
    libraryItem,
    bookshelfView,
    orderBy,
    sortingIgnorePrefix = false,
    seriesProgressPercent,
    sizeMultiplier,
    dateFormat,
    timeFormat,
    showSubtitles,
    isSelectionMode = false,
    selected = false,
    onSelect,
  } = props

  const t = useTypeSafeTranslations()
  const router = useRouter()
  const coverAspect = useBookCoverAspectRatio()
  const { sizeMultiplier: contextSizeMultiplier } = useCardSize()
  const cardId = useId()

  // Use prop to override context value if provided
  const effectiveSizeMultiplier = sizeMultiplier ?? contextSizeMultiplier

  const [isHovering, setIsHovering] = useState(false)
  const [partsOpen, setPartsOpen] = useState(false)
  const groupedItems = libraryItem.groupedItems

  const collapsedSeries = libraryItem.collapsedSeries
  const booksInSeries = collapsedSeries?.numBooks || 0
  const seriesSequenceList = collapsedSeries?.seriesSequenceList || null
  const seriesName = collapsedSeries?.name || null

  const coverHeight = 192 * effectiveSizeMultiplier
  const coverWidth = coverHeight / coverAspect
  const placeholderUrl = getPlaceholderCoverUrl()

  const media = libraryItem.media
  const hasCover = !!media.coverPath

  // Keep useMemo for computeProgress since it's an actual computation
  const {
    percent: userProgressPercent,
    isFinished: itemIsFinished,
    lastUpdated,
    startedAt,
    finishedAt,
  } = useMemo(
    () => computeProgress({ progress: null, seriesProgressPercent, useSeriesProgress: true }),
    [seriesProgressPercent]
  )

  const params = useParams()
  const libParam = typeof params?.library === 'string' && params.library ? params.library : libraryItem.libraryId
  const hasParts = !!groupedItems && groupedItems.length > 1

  const handleCardClick = () => {
    // A collapsed multi-part group (discs / volumes / parts) opens the parts
    // list instead of a series page — its series id is synthetic.
    if (hasParts) {
      setPartsOpen(true)
      return
    }
    if (collapsedSeries) {
      router.push(`/library/${libParam}/series/${collapsedSeries.id}`)
    }
  }

  const displayTitle = (() => {
    if (!collapsedSeries) return '\u00A0'
    const ignorePrefix = orderBy === 'media.metadata.title' && sortingIgnorePrefix
    const name = ignorePrefix ? (collapsedSeries.nameIgnorePrefix ?? collapsedSeries.name) : collapsedSeries.name
    return name || '\u00A0'
  })()

  const displaySubtitle = !booksInSeries ? '\u00A0' : `${booksInSeries} ${t('LabelBooks')}`

  const titleCleaned = (() => {
    const title = collapsedSeries?.name || ''
    return title.length > 60 ? `${title.slice(0, 57)}...` : title
  })()

  const isAlternativeBookshelfView = bookshelfView === BookshelfView.DETAIL

  const renderBadges = () => {
    // Series sequence list badge (brown background, highest priority)
    if (seriesSequenceList) {
      return (
        <div
          cy-id="seriesSequenceList"
          className="absolute end-[0.375em] top-[0.375em] z-20 rounded-lg bg-amber-900 text-end shadow-modal-content"
          style={{ padding: '0.1em 0.25em' }}
        >
          <p style={{ fontSize: '0.8em' }}>#{seriesSequenceList}</p>
        </div>
      )
    }

    // Books in series badge (gold background)
    if (booksInSeries) {
      return (
        <div
          cy-id="booksInSeries"
          className="absolute end-[0.375em] top-[0.375em] z-20 rounded-lg bg-yellow-600/90 shadow-modal-content"
          style={{ padding: '0.1em 0.25em' }}
        >
          <p style={{ fontSize: '0.8em' }}>{booksInSeries}</p>
        </div>
      )
    }
    return null
  }

  const renderSeriesNameOverlay = (hovering: boolean) => {
    // Series name overlay when hovering over collapsed series
    if (hovering && seriesName) {
      return (
        <div
          cy-id="seriesNameOverlay"
          className="absolute start-0 top-0 z-10 flex h-full w-full items-center justify-center rounded-sm bg-black/60"
          style={{ padding: '1em' }}
        >
          <p className="text-center text-gray-200" style={{ fontSize: '1.1em' }}>
            {seriesName}
          </p>
        </div>
      )
    }
    return null
  }

  const partsModal = hasParts
    ? (
      <Modal isOpen={partsOpen} onClose={() => setPartsOpen(false)}>
        <div className="max-h-[70vh] w-[min(32rem,90vw)] overflow-y-auto p-4">
          <h2 className="mb-3 truncate text-lg font-semibold">{collapsedSeries?.name}</h2>
          <ul className="flex flex-col gap-1">
            {groupedItems!.map((part, partIndex) => (
              <li key={part.id}>
                <button
                  type="button"
                  className="flex w-full items-center justify-between gap-3 rounded-md px-2 py-2 text-left transition-colors hover:bg-white/10"
                  onClick={() => {
                    setPartsOpen(false)
                    router.push(`/library/${libParam}/item/${part.id}`)
                  }}
                >
                  <span className="truncate">
                    {part.sequence ? `${part.sequence}. ` : `${partIndex + 1}. `}
                    {part.title}
                  </span>
                  <span className="shrink-0 text-xs text-foreground-muted">
                    {part.numTracks} tracks
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      </Modal>
    )
    : null

  return (
    <>
      <MediaCardFrame
      width={coverWidth}
      height={coverHeight}
      onClick={handleCardClick}
      onMouseEnter={() => setIsHovering(true)}
      onMouseLeave={() => setIsHovering(false)}
      cardId={cardId}
      cy-id="collapsedSeriesCard"
      footer={
        isAlternativeBookshelfView && (
          <MediaCardDetailView
            displayTitle={displayTitle}
            displaySubtitle={displaySubtitle}
            displayLineTwo=""
            isExplicit={false}
            showSubtitles={showSubtitles}
            orderBy={orderBy}
            libraryItem={libraryItem}
            media={media}
            dateFormat={dateFormat}
            timeFormat={timeFormat}
            lastUpdated={lastUpdated}
            startedAt={startedAt}
            finishedAt={finishedAt}
          />
        )
      }
      cover={
        <MediaCardCover
          libraryItem={libraryItem}
          coverAspect={coverAspect}
          placeholderUrl={placeholderUrl}
          hasCover={hasCover}
          title={collapsedSeries?.name || ''}
          titleCleaned={titleCleaned}
          authorCleaned=""
          isPodcast={false}
          userProgressPercent={userProgressPercent}
          itemIsFinished={itemIsFinished}
        />
      }
      overlay={
        <MediaCardOverlay
          isHovering={isHovering}
          isSelectionMode={isSelectionMode}
          selected={selected}
          processing={false}
          isPending={false}
          isMoreMenuOpen={false}
          showPlayButton={false}
          showReadButton={false}
          showEditButton={false}
          playIconFontSize={0}
          moreMenuItems={[]}
          rssFeed={null}
          mediaItemShare={null}
          showError={false}
          errorText=""
          showSelectRadioButton={false}
          renderOverlayBadges={undefined}
          renderBadges={renderBadges}
          renderSeriesNameOverlay={renderSeriesNameOverlay}
          onPlay={() => {}}
          onRead={() => {}}
          onMoreAction={() => {}}
          onMoreMenuOpenChange={() => {}}
          onSelect={onSelect}
        />
      }
    />
      {partsModal}
    </>
  )
}
