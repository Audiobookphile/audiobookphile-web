'use client'

import { AlertCircle, Download, Pause, Play, RotateCcw, RotateCw, Volume1, Volume2, VolumeX } from 'lucide-react'
import { type KeyboardEvent as ReactKeyboardEvent, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { usePlayerSettings } from '@/features/player/hooks/usePlayerSettings'
import { AudioTrack } from '@/features/player/lib/AudioTrack'
import { LocalAudioPlayer } from '@/features/player/lib/LocalAudioPlayer'
import { getCoverAspectRatio } from '@/shared/lib/coverUtils'
import { secondsToTimestamp } from '@/shared/lib/datefns'
import IconBtn from '@/shared/ui/IconBtn'
import Tooltip from '@/shared/ui/Tooltip'
import LoadingSpinner from '@/shared/widgets/LoadingSpinner'
import { shouldDeferToFocusedElement } from '@/features/player/lib/hotkeyScope'
import type { AudioTrackData, Chapter, MediaItemShareResponse } from '@/types/api'
import { PlayerState } from '@/types/api'

interface SharePlayerProps {
  slug: string
  startTime?: number
}

const PROGRESS_SYNC_INTERVAL = 30 // seconds

export default function SharePlayer({ slug, startTime: startTimeParam }: SharePlayerProps) {
  // Share data
  const [shareData, setShareData] = useState<MediaItemShareResponse | null>(null)
  const [fetchError, setFetchError] = useState<string | null>(null)
  const [isLoading, setIsLoading] = useState(true)

  // Player state
  const [playerState, setPlayerState] = useState<PlayerState>(PlayerState.IDLE)
  const [currentTime, setCurrentTime] = useState(0)
  const [duration, setDuration] = useState(0)
  const [bufferedTime, setBufferedTime] = useState(0)

  // Viewport
  const [windowWidth, setWindowWidth] = useState(0)
  const [windowHeight, setWindowHeight] = useState(0)

  // Refs
  const playerRef = useRef<LocalAudioPlayer | null>(null)
  const playIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null)
  const listeningTimeSinceSync = useRef(0)
  const lastTickRef = useRef(Date.now())

  // Player settings (persisted in local storage)
  const playerSettings = usePlayerSettings()
  const { settings } = playerSettings

  // ============================================================================
  // Fetch share data
  // ============================================================================

  useEffect(() => {
    let cancelled = false

    async function fetchShareData() {
      try {
        let endpoint = `/public/share/${slug}`
        if (startTimeParam != null) {
          endpoint += `?t=${startTimeParam}`
        }

        const response = await fetch(endpoint, { credentials: 'include' })
        if (!response.ok) {
          if (response.status === 404) {
            setFetchError('Media item not found or expired')
          } else {
            setFetchError(`Failed to load (${response.status})`)
          }
          return
        }

        const data: MediaItemShareResponse = await response.json()
        if (!cancelled) {
          setShareData(data)
        }
      } catch (err) {
        console.error('[SharePlayer] Failed to fetch share data:', err)
        if (!cancelled) {
          setFetchError('Failed to load shared item')
        }
      } finally {
        if (!cancelled) {
          setIsLoading(false)
        }
      }
    }

    void fetchShareData()
    return () => {
      cancelled = true
    }
  }, [slug, startTimeParam])

  // ============================================================================
  // Derived data
  // ============================================================================

  const playbackSession = shareData?.playbackSession ?? null
  const chapters = useMemo<Chapter[]>(() => playbackSession?.chapters ?? [], [playbackSession?.chapters])
  const isPlaying = playerState === PlayerState.PLAYING
  const hasLoaded = playerState !== PlayerState.IDLE && playerState !== PlayerState.LOADING
  const coverAspectRatio = getCoverAspectRatio(playbackSession?.coverAspectRatio)

  const coverUrl = playbackSession?.coverPath ? `/public/share/${slug}/cover` : '/images/book_placeholder.svg'

  const downloadUrl = `/public/share/${slug}/download`

  const audioTracks: AudioTrack[] = useMemo(() => {
    if (!playbackSession?.audioTracks) return []
    return playbackSession.audioTracks.map((track: AudioTrackData) => new AudioTrack(track))
  }, [playbackSession?.audioTracks])

  const currentChapter = useMemo(
    () => chapters.find((ch) => ch.start <= currentTime && currentTime < ch.end) ?? null,
    [chapters, currentTime]
  )

  // Cover size calculations
  const isMobileLandscape = windowWidth > windowHeight && windowHeight < 450

  const coverWidth = useMemo(() => {
    const availableCoverWidth = Math.min(450, windowWidth - 32)
    const availableCoverHeight = Math.min(450, windowHeight - 250)
    const mostCoverHeight = availableCoverWidth * coverAspectRatio
    if (mostCoverHeight > availableCoverHeight) {
      return availableCoverHeight / coverAspectRatio
    }
    return availableCoverWidth
  }, [windowWidth, windowHeight, coverAspectRatio])

  const coverHeight = coverWidth * coverAspectRatio

  // Track bar calculations
  const playedPercent = duration ? Math.min(100, (currentTime / duration) * 100) : 0
  const bufferedPercent = duration ? Math.min(100, (bufferedTime / duration) * 100) : 0
  const timeRemaining = duration - currentTime
  const currentTimeFormatted = secondsToTimestamp(currentTime)
  const timeRemainingFormatted =
    timeRemaining < 0 ? secondsToTimestamp(timeRemaining * -1) : `-${secondsToTimestamp(timeRemaining)}`

  // ============================================================================
  // Progress sync
  // ============================================================================

  const sendProgressSync = useCallback(
    (time: number) => {
      fetch(`/public/share/${slug}/progress`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ currentTime: time }),
        credentials: 'include',
      }).catch((err) => console.error('[SharePlayer] Progress sync failed:', err))
    },
    [slug]
  )

  // ============================================================================
  // Play interval (time tracking + progress sync)
  // ============================================================================

  const startPlayInterval = useCallback(() => {
    if (playIntervalRef.current) clearInterval(playIntervalRef.current)
    lastTickRef.current = Date.now()

    playIntervalRef.current = setInterval(() => {
      if (!playerRef.current) return
      const time = playerRef.current.getCurrentTime()
      setCurrentTime(time)

      const exactTimeElapsed = (Date.now() - lastTickRef.current) / 1000
      lastTickRef.current = Date.now()
      listeningTimeSinceSync.current += exactTimeElapsed
      if (listeningTimeSinceSync.current >= PROGRESS_SYNC_INTERVAL) {
        listeningTimeSinceSync.current = 0
        sendProgressSync(time)
      }
    }, 1000)
  }, [sendProgressSync])

  const stopPlayInterval = useCallback(() => {
    if (playIntervalRef.current) {
      clearInterval(playIntervalRef.current)
      playIntervalRef.current = null
    }
  }, [])

  // ============================================================================
  // Player setup
  // ============================================================================

  useEffect(() => {
    if (!shareData || !playbackSession || audioTracks.length === 0) return

    const player = new LocalAudioPlayer()
    playerRef.current = player

    player.on('stateChange', (state) => {
      setPlayerState(state)

      if (state === PlayerState.LOADED || state === PlayerState.PLAYING) {
        setDuration(player.getDuration())
      }
    })

    player.on('timeupdate', (time) => {
      setCurrentTime(time)
    })

    player.on('buffertimeUpdate', (time) => {
      setBufferedTime(time)
    })

    player.on('error', (error) => {
      console.error('[SharePlayer] Player error:', error)
    })

    player.on('finished', () => {
      console.log('[SharePlayer] Playback finished')
    })

    const sessionStartTime =
      startTimeParam != null && !Number.isNaN(startTimeParam) && startTimeParam >= 0
        ? startTimeParam
        : playbackSession.currentTime || 0
    player.set(null, audioTracks, false, sessionStartTime, false)

    return () => {
      player.destroy()
      playerRef.current = null
    }
    // Only init player once when shareData/audioTracks become available
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shareData, audioTracks])

  // Manage play interval based on player state
  useEffect(() => {
    if (isPlaying) {
      startPlayInterval()
    } else {
      stopPlayInterval()
    }
    return stopPlayInterval
  }, [isPlaying, startPlayInterval, stopPlayInterval])

  // ============================================================================
  // Controls
  // ============================================================================

  const play = useCallback(() => {
    playerRef.current?.play()
  }, [])

  const pause = useCallback(() => {
    playerRef.current?.pause()
  }, [])

  const playPause = useCallback(() => {
    if (isPlaying) {
      pause()
    } else {
      play()
    }
  }, [isPlaying, play, pause])

  const seek = useCallback(
    (time: number) => {
      if (!playerRef.current || !hasLoaded) return
      playerRef.current.seek(time, isPlaying)
      setCurrentTime(time)
    },
    [hasLoaded, isPlaying]
  )

  const jumpForward = useCallback(() => {
    if (!playerRef.current || !hasLoaded) return
    const time = playerRef.current.getCurrentTime()
    seek(Math.min(time + settings.jumpForwardAmount, duration))
  }, [hasLoaded, seek, settings.jumpForwardAmount, duration])

  const jumpBackward = useCallback(() => {
    if (!playerRef.current || !hasLoaded) return
    const time = playerRef.current.getCurrentTime()
    seek(Math.max(time - settings.jumpBackwardAmount, 0))
  }, [hasLoaded, seek, settings.jumpBackwardAmount])

  const handleTrackKeyDown = useCallback(
    (event: ReactKeyboardEvent<HTMLDivElement>) => {
      if (!duration) return
      const step = Math.max(1, settings.jumpForwardAmount)
      let nextTime: number | null = null

      if (event.key === 'ArrowRight' || event.key === 'ArrowUp') nextTime = currentTime + step
      if (event.key === 'ArrowLeft' || event.key === 'ArrowDown') nextTime = currentTime - step
      if (event.key === 'Home') nextTime = 0
      if (event.key === 'End') nextTime = duration
      if (nextTime === null) return

      event.preventDefault()
      seek(Math.min(duration, Math.max(0, nextTime)))
    },
    [currentTime, duration, seek, settings.jumpForwardAmount]
  )

  const setVolume = useCallback(
    (vol: number) => {
      playerSettings.setVolume(vol)
      playerRef.current?.setVolume(vol)
    },
    [playerSettings]
  )

  const setPlaybackRate = useCallback(
    (rate: number) => {
      playerSettings.setPlaybackRate(rate)
      playerRef.current?.setPlaybackRate(rate)
    },
    [playerSettings]
  )

  // Apply settings when player is ready
  useEffect(() => {
    if (isPlaying && playerRef.current) {
      playerRef.current.setPlaybackRate(settings.playbackRate)
      playerRef.current.setVolume(settings.volume)
    }
  }, [isPlaying, settings.playbackRate, settings.volume])

  // ============================================================================
  // Media Session API
  // ============================================================================

  useEffect(() => {
    if (!playbackSession || !('mediaSession' in navigator)) return

    if (typeof MediaMetadata === 'function') {
      try {
        navigator.mediaSession.metadata = new MediaMetadata({
          title: playbackSession.displayTitle || 'No title',
          artist: playbackSession.displayAuthor || 'Unknown',
          artwork: playbackSession.coverPath ? [{ src: coverUrl }] : [],
        })
      } catch {
        // Older in-car browsers may reject partial MediaMetadata
      }
    }

    const safeSetAction = (action: MediaSessionAction, handler: MediaSessionActionHandler | null) => {
      try {
        navigator.mediaSession.setActionHandler(action, handler)
      } catch {
        // Unsupported actions (e.g. 'seekto' on Chromium 79 / Tesla MCU2) are safely ignored
      }
    }

    safeSetAction('play', play)
    safeSetAction('pause', pause)
    safeSetAction('stop', pause)
    safeSetAction('seekbackward', jumpBackward)
    safeSetAction('seekforward', jumpForward)
    safeSetAction('seekto', (e) => {
      if (e.seekTime != null && !isNaN(e.seekTime)) seek(e.seekTime)
    })
    safeSetAction('previoustrack', jumpBackward)
    safeSetAction('nexttrack', jumpForward)
  }, [playbackSession, coverUrl, play, pause, jumpBackward, jumpForward, seek])

  // Update media session playback state
  useEffect(() => {
    if ('mediaSession' in navigator) {
      navigator.mediaSession.playbackState = isPlaying ? 'playing' : 'paused'
    }
  }, [isPlaying])

  // ============================================================================
  // Window resize
  // ============================================================================

  useEffect(() => {
    const handleResize = () => {
      setWindowWidth(window.innerWidth)
      setWindowHeight(window.innerHeight)
    }
    handleResize()
    window.addEventListener('resize', handleResize)
    return () => window.removeEventListener('resize', handleResize)
  }, [])

  // ============================================================================
  // Keyboard hotkeys
  // ============================================================================

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (!playerRef.current || !hasLoaded) return
      // This page is a public share view with a form on it. Without this guard
      // the hotkeys swallowed Space and the arrow keys even while the visitor was
      // typing into a text field, and the scrubber below is a role="slider" that
      // handles its own arrows -- so one ArrowRight both seeked 5s and jumped the
      // track. Same rule as the in-app player; see hotkeyScope.
      if (shouldDeferToFocusedElement(document.activeElement, e.code, e.shiftKey)) return

      switch (e.key) {
        case ' ':
        case 'MediaPlayPause':
          e.preventDefault()
          playPause()
          break
        case 'ArrowLeft':
          e.preventDefault()
          jumpBackward()
          break
        case 'ArrowRight':
          e.preventDefault()
          jumpForward()
          break
        case 'ArrowUp':
          e.preventDefault()
          setVolume(Math.min(settings.volume + 0.05, 1))
          break
        case 'ArrowDown':
          e.preventDefault()
          setVolume(Math.max(settings.volume - 0.05, 0))
          break
      }
    }

    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [hasLoaded, playPause, jumpBackward, jumpForward, setVolume, settings.volume])

  // ============================================================================
  // Track bar interaction
  // ============================================================================

  const trackRef = useRef<HTMLDivElement>(null)

  const handleTrackClick = useCallback(
    (e: React.MouseEvent<HTMLDivElement>) => {
      if (!hasLoaded || !trackRef.current || !duration) return
      const rect = trackRef.current.getBoundingClientRect()
      const offsetX = e.clientX - rect.left
      const perc = offsetX / rect.width
      const time = perc * duration
      if (!isNaN(time)) seek(time)
    },
    [hasLoaded, duration, seek]
  )

  // ============================================================================
  // Download
  // ============================================================================

  const downloadShareItem = useCallback(() => {
    const a = document.createElement('a')
    a.href = downloadUrl
    a.download = ''
    document.body.appendChild(a)
    a.click()
    document.body.removeChild(a)
  }, [downloadUrl])

  // ============================================================================
  // Volume icon
  // ============================================================================

  const VolumeIcon = settings.volume === 0 ? VolumeX : settings.volume < 0.5 ? Volume1 : Volume2

  const toggleMute = useCallback(() => {
    const newVol = playerSettings.toggleMute()
    playerRef.current?.setVolume(newVol)
  }, [playerSettings])

  // ============================================================================
  // Render
  // ============================================================================

  if (isLoading) {
    return (
      <div
        className="flex h-dvh w-full items-center justify-center bg-neutral-900 text-foreground"
        role="status"
        aria-live="polite"
      >
        <div className="flex flex-col items-center gap-6">
          <LoadingSpinner size="la-3x" color="rgb(168 85 247)" />
          <p className="text-xl font-black tracking-widest text-white/40 uppercase">Loading...</p>
        </div>
      </div>
    )
  }

  if (fetchError || !shareData || !playbackSession) {
    return (
      <div className="flex h-dvh w-full items-center justify-center bg-neutral-900 text-foreground">
        <div className="flex flex-col items-center gap-6 rounded-3xl border border-white/10 bg-white/5 p-12 backdrop-blur-xl">
          <AlertCircle size={64} className="text-error drop-shadow-[0_0_15px_rgba(var(--error-rgb),0.5)]" />
          <p className="text-2xl font-black tracking-widest text-white/90 uppercase">
            {fetchError || 'Failed to load shared item'}
          </p>
        </div>
      </div>
    )
  }

  return (
    <div className="h-dvh max-h-dvh w-full max-w-full overflow-hidden bg-neutral-900">
      {/* Background gradient overlay */}
      <div className="pointer-events-none absolute inset-0 h-screen w-screen bg-gradient-to-b from-transparent via-transparent to-neutral-800" />

      {/* Main content */}
      <div className="absolute inset-0 z-10 flex h-dvh w-screen items-center justify-center">
        <div className="w-full p-2 sm:p-4 md:p-8">
          {/* Cover image */}
          {!isMobileLandscape && (
            <div className="mx-auto my-2 overflow-hidden rounded-xl" style={{ width: coverWidth, height: coverHeight }}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={coverUrl} alt="" className="h-full w-full object-contain" crossOrigin="anonymous" />
            </div>
          )}

          {/* Title */}
          <p className="mb-1 line-clamp-2 text-center text-2xl font-semibold text-foreground lg:text-3xl">
            {playbackSession.displayTitle || 'No title'}
          </p>

          {/* Author */}
          {playbackSession.displayAuthor && (
            <p className="mb-1 truncate text-center text-lg font-semibold text-slate-400 lg:text-xl">
              {playbackSession.displayAuthor}
            </p>
          )}

          {/* Player UI */}
          <div className="mx-auto w-full max-w-2xl pt-8">
            {/* Track bar */}
            <div className="mb-2">
              <div
                role="slider"
                tabIndex={0}
                aria-label="Playback position"
                aria-valuemin={0}
                aria-valuemax={Math.max(0, duration)}
                aria-valuenow={Math.min(currentTime, Math.max(0, duration))}
                aria-valuetext={currentTimeFormatted}
                onKeyDown={handleTrackKeyDown}
                ref={trackRef}
                className="relative h-2 w-full cursor-pointer overflow-hidden rounded-full bg-white/10 transition-transform duration-100 hover:scale-y-125"
                onClick={handleTrackClick}
              >
                {/* Buffered */}
                <div
                  className="pointer-events-none absolute top-0 left-0 h-full bg-white/20 transition-[width] duration-75"
                  style={{ width: `${bufferedPercent}%` }}
                />
                {/* Played */}
                <div
                  className="pointer-events-none absolute top-0 left-0 h-full bg-white transition-[width] duration-75"
                  style={{ width: `${playedPercent}%` }}
                />
                {/* Loading shimmer */}
                {playerState === PlayerState.LOADING && (
                  <div className="loading-track-slide pointer-events-none absolute top-0 h-full w-1/4 bg-gradient-to-r from-transparent via-white/20 to-transparent" />
                )}
              </div>

              {/* Time display */}
              <div className="mt-1 flex items-center justify-between">
                <p className="font-mono text-xs text-slate-400">{currentTimeFormatted}</p>
                {currentChapter && <p className="truncate px-2 text-xs text-slate-400">{currentChapter.title}</p>}
                <p className="font-mono text-xs text-slate-400">{timeRemainingFormatted}</p>
              </div>
            </div>

            {/* Controls */}
            <div className="flex items-center justify-center gap-3 sm:gap-4">
              {/* Volume */}
              <Tooltip text="Volume" position="top">
                <IconBtn
                  borderless
                  size="custom"
                  className="h-10 w-10 text-white/60 transition-colors hover:text-white"
                  onClick={toggleMute}
                  ariaLabel="Volume"
                >
                  <VolumeIcon size={24} />
                </IconBtn>
              </Tooltip>

              {/* Jump backward */}
              <Tooltip text={`Jump back ${settings.jumpBackwardAmount}s`} position="top">
                <IconBtn
                  borderless
                  size="custom"
                  className="h-12 w-12 text-white/60 transition-colors hover:text-white"
                  onClick={jumpBackward}
                  ariaLabel={`Jump back ${settings.jumpBackwardAmount}s`}
                >
                  <RotateCcw size={28} />
                </IconBtn>
              </Tooltip>

              {/* Play/Pause */}
              <IconBtn
                borderless
                size="custom"
                loading={playerState === PlayerState.LOADING}
                outlined={false}
                className="h-16 w-16 rounded-full bg-accent text-white shadow-[0_0_20px_rgba(245,158,11,0.3)] transition-all hover:scale-110 active:scale-95"
                onClick={playPause}
                ariaLabel={isPlaying ? 'Pause' : 'Play'}
              >
                {isPlaying ? (
                  <Pause size={32} fill="currentColor" />
                ) : (
                  <Play size={32} fill="currentColor" className="ml-1" />
                )}
              </IconBtn>

              {/* Jump forward */}
              <Tooltip text={`Jump forward ${settings.jumpForwardAmount}s`} position="top">
                <IconBtn
                  borderless
                  size="custom"
                  className="h-12 w-12 text-white/60 transition-colors hover:text-white"
                  onClick={jumpForward}
                  ariaLabel={`Jump forward ${settings.jumpForwardAmount}s`}
                >
                  <RotateCw size={28} />
                </IconBtn>
              </Tooltip>

              {/* Playback rate */}
              <Tooltip text="Playback speed" position="top">
                <button
                  type="button"
                  onClick={() => {
                    const rates = [0.5, 0.75, 1, 1.25, 1.5, 2]
                    const currentIdx = rates.indexOf(settings.playbackRate)
                    const nextRate = rates[(currentIdx + 1) % rates.length]
                    setPlaybackRate(nextRate)
                  }}
                  className="min-w-[3rem] cursor-pointer text-center text-sm font-medium text-slate-300 tabular-nums transition-colors hover:text-white"
                >
                  {settings.playbackRate}x
                </button>
              </Tooltip>
            </div>
          </div>

          {/* Download button */}
          {shareData.isDownloadable && (
            <Tooltip text="Download" position="bottom" className="absolute top-6 left-6">
              <button
                aria-label="Download"
                className="text-white/40 transition-all hover:scale-110 hover:text-white active:scale-95"
                onClick={downloadShareItem}
              >
                <Download size={32} />
              </button>
            </Tooltip>
          )}
        </div>
      </div>
    </div>
  )
}
