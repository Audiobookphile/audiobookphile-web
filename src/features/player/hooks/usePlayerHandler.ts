import { useCallback, useEffect, useRef, useState } from 'react'
import { usePlaybackSession } from '@/features/player/hooks/usePlaybackSession'
import { closePlaybackSession } from '@/features/player/actions/playbackActions'
import { isStaleSessionResponse } from '@/features/player/lib/sessionFreshness'
import {
  type PlayerSettings,
  type UsePlayerSettingsReturn,
  usePlayerSettings,
} from '@/features/player/hooks/usePlayerSettings'
import { AudioTrack } from '@/features/player/lib/AudioTrack'
import { LocalAudioPlayer } from '@/features/player/lib/LocalAudioPlayer'
import { playSleepTimerExpiryChime } from '@/features/player/lib/soundEffects'
import { useGlobalToast } from '@/shared/contexts/ToastContext'
import { useTypeSafeTranslations } from '@/shared/hooks/useTypeSafeTranslations'
import type { Chapter, LibraryItem, PlaybackSession, PlayMethod } from '@/types/api'
import { PlayerState } from '@/types/api'

export interface PlayerHandlerState {
  /** Current player state */
  playerState: PlayerState
  /** Current playback time in seconds */
  currentTime: number
  /** Total duration in seconds */
  duration: number
  /** Buffered time in seconds */
  bufferedTime: number
  /** Current volume (0-1) */
  volume: number
  /** Whether using HLS transcode */
  isHlsTranscode: boolean
  /** Current play method */
  playMethod: PlayMethod | null
  /** Active session ID */
  sessionId: string | null
  /** Display title from session */
  displayTitle: string | null
  /** Display author from session */
  displayAuthor: string | null
  /** Current chapters */
  chapters: Chapter[]
  /** Current chapter */
  currentChapter: Chapter | null
  /** Next chapter */
  nextChapter: Chapter | null
  /** Previous chapter */
  previousChapter: Chapter | null
  /** Player settings (persisted in local storage) */
  settings: PlayerSettings
  /** Remaining time in seconds for the sleep timer, null if inactive */
  sleepTimerRemaining: number | null
}

export interface PlayerHandlerControls {
  /** Load and start playing a library item */
  load: (libraryItem: LibraryItem, episodeId?: string | null, startTimeOverride?: number) => Promise<void>
  /** Play */
  play: () => void
  /** Pause */
  pause: () => void
  /** Toggle play/pause */
  playPause: () => void
  /** Seek to a specific time */
  seek: (time: number) => void
  /** Jump forward by configured amount */
  jumpForward: () => void
  /** Jump backward by configured amount */
  jumpBackward: () => void
  /** Jump to the beginning of next chapter */
  jumpToNextChapter: () => void
  /** Jump to the beginning of previous chapter or start of current */
  jumpToPreviousChapter: () => void
  /** Set volume (0-1) */
  setVolume: (volume: number) => void
  /** Toggle mute on/off */
  toggleMute: () => void
  /** Set playback rate */
  setPlaybackRate: (rate: number) => void
  /** Increment playback rate by configured amount */
  incrementPlaybackRate: () => void
  /** Decrement playback rate by configured amount */
  decrementPlaybackRate: () => void
  /** Update player settings */
  updateSettings: UsePlayerSettingsReturn['updateSettings']
  /** Close the player and end session */
  closePlayer: () => Promise<void>
  /** Start a sleep timer with the given duration in seconds */
  startSleepTimer: (duration: number) => void
  /** Extend the active sleep timer by a given number of seconds */
  extendSleepTimer: (seconds: number) => void
  /** Cancel the active sleep timer */
  stopSleepTimer: () => void
}

export interface UsePlayerHandlerReturn {
  state: PlayerHandlerState
  controls: PlayerHandlerControls
}

// ============================================================================
// Hook
// ============================================================================

/**
 * Hook that manages the audio player and playback sessions.
 * This is the main orchestrator for audio playback - it instantiates
 * the LocalAudioPlayer and coordinates with the server for session management.
 */
export function usePlayerHandler(): UsePlayerHandlerReturn {
  // Player settings (persisted in local storage)
  const playerSettings = usePlayerSettings()
  const { settings } = playerSettings
  const { showToast } = useGlobalToast()
  const t = useTypeSafeTranslations()

  // NOTE: this hook used to keep a `closePlayerRef` so that setupPlayerListeners
  // — declared before the controls, and so unable to reference them without
  // hitting their temporal dead zone — could tear the player down from the
  // `error` and `finished` handlers. Neither handler does that any more: terminal
  // teardown belongs to MediaPlayerContainer, which also has to clear the stream
  // state and so cannot be done from in here. The ref was therefore a write-only
  // local, and it is gone rather than left as a decoy for the next reader.

  // Player state
  const [playerState, setPlayerState] = useState<PlayerState>(PlayerState.IDLE)
  const [currentTime, setCurrentTime] = useState(0)
  const [duration, setDuration] = useState(0)
  const [bufferedTime, setBufferedTime] = useState(0)
  const [isHlsTranscode, setIsHlsTranscode] = useState(false)
  const [playMethod, setPlayMethod] = useState<PlayMethod | null>(null)
  const [sessionId, setSessionId] = useState<string | null>(null)
  const [displayTitle, setDisplayTitle] = useState<string | null>(null)
  const [displayAuthor, setDisplayAuthor] = useState<string | null>(null)
  const [chapters, setChapters] = useState<Chapter[]>([])
  const [sleepTimerRemaining, setSleepTimerRemaining] = useState<number | null>(null)

  // Refs
  const playerRef = useRef<LocalAudioPlayer | null>(null)
  const audioTracksRef = useRef<AudioTrack[]>([])
  const libraryItemRef = useRef<LibraryItem | null>(null)
  const sessionIdRef = useRef<string | null>(null)
  const lastPausedAtRef = useRef<number | null>(null)

  // Refs for values needed in callbacks (to avoid stale closures)
  const playbackRateRef = useRef(settings.playbackRate)
  playbackRateRef.current = settings.playbackRate

  const volumeRef = useRef(settings.volume)
  volumeRef.current = settings.volume

  const sleepTimerChimeRef = useRef(settings.sleepTimerChime)
  sleepTimerChimeRef.current = settings.sleepTimerChime

  const sleepTimerFadeOutRef = useRef(settings.sleepTimerFadeOutDuration)
  sleepTimerFadeOutRef.current = settings.sleepTimerFadeOutDuration

  // The equalizer is applied when a playback session starts, which happens once
  // per book rather than on every settings change. Reading it through refs keeps
  // `handleSessionReady` from being rebuilt -- and the session lifecycle with it
  // -- every time the user drags an equalizer slider.
  const equalizerPresetRef = useRef(settings.equalizerPreset)
  equalizerPresetRef.current = settings.equalizerPreset

  const volumeBoostRef = useRef(settings.volumeBoost)
  volumeBoostRef.current = settings.volumeBoost

  const currentChapter = chapters.find((chapter) => chapter.start <= currentTime && chapter.end > currentTime) ?? null
  const nextChapter = chapters.find((chapter) => chapter.start > currentTime && chapter.end > currentTime) ?? null
  const previousChapter =
    chapters.findLast((chapter) => chapter.end <= currentTime && chapter.start < currentTime) ?? null

  // ============================================================================
  // Session Management
  // ============================================================================

  const handleSessionReady = useCallback(
    (session: PlaybackSession, audioTracks: AudioTrack[], hlsTranscode: boolean) => {
      // Stale-response guard. `load` is async and the session start is a network
      // round trip, so two rapid Play presses can be in flight at once: A is
      // loading, the user presses Play on B, `libraryItemRef` becomes B, and then
      // A's session response arrives. The old code took the item from
      // `libraryItemRef.current` (now B) and the tracks from the response (A's),
      // then called `set(itemB, tracksA)`. The bar showed B's title and cover
      // while playing A's audio, progress synced against B, and B's saved
      // position never advanced. See isStaleSessionResponse.
      const currentItem = libraryItemRef.current
      if (isStaleSessionResponse(session.libraryItemId, currentItem?.id)) {
        console.warn(
          `[usePlayerHandler] discarding stale session ${session.id} for ${session.libraryItemId}; ` +
            `now playing ${currentItem?.id}`
        )
        // Close it rather than dropping it on the floor. This is why the stale
        // session's id must be recorded here and nowhere else: `load` only closes
        // the previous session when it knows its id, and a session that is never
        // adopted is never known, so ignoring it without closing would leak an
        // open server session per superseded Play press.
        void closePlaybackSession(session.id, null).catch(() => {
          // Best effort: the session may already have been closed, and a failure
          // here must not surface to the user mid-playback.
        })
        return
      }

      setSessionId(session.id)
      sessionIdRef.current = session.id
      setDisplayTitle(session.displayTitle)
      setDisplayAuthor(session.displayAuthor)
      setChapters(
        (session.chapters ?? []).map((chapter) => {
          const start = parseFloat((chapter.start ?? 0).toFixed(6))
          const end = parseFloat((chapter.end ?? 0).toFixed(6))
          return {
            ...chapter,
            start,
            end,
          }
        })
      )
      setPlayMethod(session.playMethod)
      setIsHlsTranscode(hlsTranscode)
      setDuration(session.duration)

      audioTracksRef.current = audioTracks

      // Start playback
      const item = libraryItemRef.current
      if (item && typeof window !== 'undefined') {
        try {
          const perBookRateStr = localStorage.getItem(`perBookPlaybackRate_${item.id}`)
          if (perBookRateStr) {
            const perBookRate = parseFloat(perBookRateStr)
            if (!isNaN(perBookRate) && perBookRate >= 0.25 && perBookRate <= 4) {
              playbackRateRef.current = perBookRate
              playerSettings.setPlaybackRate(perBookRate)
            }
          }
        } catch {
          // Ignore localStorage availability issues
        }
      }

      if (playerRef.current && item) {
        playerRef.current.set(item, audioTracks, hlsTranscode, session.currentTime, true)
        playerRef.current.setEqualizerPreset(equalizerPresetRef.current)
        const volumeBoost = volumeBoostRef.current
        if (volumeBoost) {
          playerRef.current.setVolumeBoost(volumeBoost)
        }
      }
    },
    [playerSettings]
  )

  const handleSessionError = useCallback(
    (error: Error) => {
      console.error('[usePlayerHandler] Session error:', error)
      setPlayerState(PlayerState.ERROR)
      // Previously silent: the player sat in ERROR with no explanation, so a
      // failed session looked like "press play, nothing happens". Surface the
      // backend's reason (missing files, auth, bad payload) as a toast — it is
      // also the fastest route to the true root cause from a bug report.
      const detail = error?.message?.trim()
      showToast(detail ? `${t('ToastPlaybackFailed')}: ${detail}` : t('ToastPlaybackFailed'), {
        type: 'error',
        duration: 8000,
      })
    },
    [showToast, t]
  )

  const { startSession, closeSession, startSyncInterval, stopSyncInterval } = usePlaybackSession({
    onSessionReady: handleSessionReady,
    onError: handleSessionError,
  })

  // ============================================================================
  // Player Setup
  // ============================================================================

  const setupPlayerListeners = useCallback(
    (player: LocalAudioPlayer) => {
      player.on('stateChange', (state) => {
        setPlayerState(state)

        if (state === PlayerState.PLAYING) {
          // Start sync interval when playing
          startSyncInterval(
            () => playerRef.current?.getCurrentTime() ?? 0,
            () => playerRef.current?.getDuration() ?? 0
          )
          // Apply playback rate and volume from refs to avoid stale closures
          player.setPlaybackRate(playbackRateRef.current)
          player.setVolume(volumeRef.current)
        } else {
          stopSyncInterval()
          if (state === PlayerState.PAUSED) {
            lastPausedAtRef.current = Date.now()
          }
        }

        // Update current time on state changes
        if (state !== PlayerState.LOADING) {
          setCurrentTime(player.getCurrentTime())
        }

        // Update duration when loaded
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

      player.on('durationChange', (dur) => {
        setDuration(dur)
      })

      player.on('error', (error) => {
        console.error('[usePlayerHandler] Player error:', error)
        // Fatal after LocalAudioPlayer's retry budget. Previously swallowed —
        // the UI had no ERROR rendering, leaving a silently dead player.
        showToast(t('ToastPlaybackFailed'), { type: 'error', duration: 6000 })
        // Deliberately NOT closePlayer() here. closePlayer() resets the state to
        // IDLE, which (a) erased the ERROR state in the same tick so the
        // container never saw it, and (b) left `streamLibraryItem` set, because
        // only clearStreamMedia() clears that. The bar therefore stayed on screen
        // showing the failed book with a Play button wired to a destroyed player:
        // tapping it ran playerRef.current?.playPause() on a null ref, so
        // nothing happened, with no toast and no error. Tearing down is the
        // container's decision, and it does both halves in the right order.
        setPlayerState(PlayerState.ERROR)
      })

      player.on('finished', () => {
        console.log('[usePlayerHandler] Playback finished')
        // Same reason as the error path: LocalAudioPlayer emits stateChange
        // (FINISHED) and finished back to back, so calling closePlayer() here
        // overwrote FINISHED with IDLE before React could commit an intermediate
        // render. MediaPlayerContainer's auto-advance effect gates on FINISHED,
        // so it could never fire and the queue never advanced. Leave the state
        // as FINISHED and let the container either advance or clear.
      })
    },
    [startSyncInterval, stopSyncInterval, showToast, t]
  )

  // Time update interval for smoother progress updates during playback
  useEffect(() => {
    if (playerState !== PlayerState.PLAYING) return

    const interval = setInterval(() => {
      if (playerRef.current) {
        setCurrentTime(playerRef.current.getCurrentTime())
      }
    }, 250) // Update 4 times per second for smooth UI

    return () => clearInterval(interval)
  }, [playerState])

  // Sleep timer interval with smooth 15-second acoustic fade-out
  useEffect(() => {
    if (sleepTimerRemaining === null) return

    const interval = setInterval(() => {
      setSleepTimerRemaining((prev) => {
        if (prev === null) return null
        if (prev <= 1) {
          playerRef.current?.pause()
          playerRef.current?.setVolume(volumeRef.current)
          if (sleepTimerChimeRef.current) {
            playSleepTimerExpiryChime()
          }
          return null
        }
        // Graceful fade-out during the configured final seconds
        const fadeDuration = sleepTimerFadeOutRef.current
        if (fadeDuration > 0 && prev <= fadeDuration + 1) {
          const fadeFactor = Math.max(0.05, (prev - 1) / fadeDuration)
          playerRef.current?.setVolume(volumeRef.current * fadeFactor)
        }
        return prev - 1
      })
    }, 1000)

    return () => clearInterval(interval)
  }, [sleepTimerRemaining])

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      if (playerRef.current) {
        playerRef.current.destroy()
        playerRef.current = null
      }
    }
  }, [])

  // ============================================================================
  // Controls
  // ============================================================================

  const load = useCallback(
    async (libraryItem: LibraryItem, episodeId?: string | null, startTimeOverride?: number) => {
      // Close existing session if any (use ref to avoid stale closure)
      if (sessionIdRef.current) {
        stopSyncInterval()
        await closeSession(
          () => playerRef.current?.getCurrentTime() ?? 0,
          () => playerRef.current?.getDuration() ?? 0
        )
        sessionIdRef.current = null
      }

      // Store reference to library item
      libraryItemRef.current = libraryItem
      setPlayerState(PlayerState.LOADING)

      // Initialize player if needed
      if (!playerRef.current) {
        playerRef.current = new LocalAudioPlayer()
        setupPlayerListeners(playerRef.current)
      }

      // Start session - this will trigger handleSessionReady which starts playback
      await startSession(libraryItem, playerRef.current.playableMimeTypes, episodeId ?? undefined, startTimeOverride)
    },
    [closeSession, stopSyncInterval, setupPlayerListeners, startSession]
  )

  const applySmartRewindIfNeeded = useCallback(() => {
    if (!lastPausedAtRef.current || !playerRef.current) return
    const { smartRewindEnabled, smartRewindSeconds } = settings
    if (!smartRewindEnabled) {
      lastPausedAtRef.current = null
      return
    }

    const elapsedSeconds = (Date.now() - lastPausedAtRef.current) / 1000
    let rewind = 0
    if (elapsedSeconds >= 7200) {
      rewind = smartRewindSeconds
    } else if (elapsedSeconds >= 1800) {
      rewind = Math.min(smartRewindSeconds, 20)
    } else if (elapsedSeconds >= 120) {
      rewind = Math.min(smartRewindSeconds, 10)
    }
    if (rewind > 0) {
      const current = playerRef.current.getCurrentTime()
      const target = Math.max(0, current - rewind)
      playerRef.current.seek(target, false)
      setCurrentTime(target)
    }
    lastPausedAtRef.current = null
  }, [settings])

  const play = useCallback(() => {
    applySmartRewindIfNeeded()
    playerRef.current?.play()
  }, [applySmartRewindIfNeeded])

  const pause = useCallback(() => {
    lastPausedAtRef.current = Date.now()
    playerRef.current?.pause()
  }, [])

  const playPause = useCallback(() => {
    if (playerState !== PlayerState.PLAYING) {
      applySmartRewindIfNeeded()
    } else {
      lastPausedAtRef.current = Date.now()
    }
    playerRef.current?.playPause()
  }, [applySmartRewindIfNeeded, playerState])

  const seek = useCallback(
    (time: number) => {
      if (!playerRef.current) return
      const isPlaying = playerState === PlayerState.PLAYING
      playerRef.current.seek(time, isPlaying)
      setCurrentTime(time)
    },
    [playerState]
  )

  const jumpForward = useCallback(() => {
    if (!playerRef.current || !duration) return
    const newTime = Math.min(currentTime + settings.jumpForwardAmount, duration)
    seek(newTime)
  }, [currentTime, duration, seek, settings.jumpForwardAmount])

  const jumpBackward = useCallback(() => {
    if (!playerRef.current) return
    const newTime = Math.max(currentTime - settings.jumpBackwardAmount, 0)
    seek(newTime)
  }, [currentTime, seek, settings.jumpBackwardAmount])

  const jumpToNextChapter = useCallback(() => {
    if (nextChapter) {
      seek(nextChapter.start)
    }
  }, [nextChapter, seek])

  const jumpToPreviousChapter = useCallback(() => {
    if (currentChapter && currentTime - currentChapter.start > 3) {
      seek(currentChapter.start)
    } else if (previousChapter) {
      seek(previousChapter.start)
    }
  }, [currentChapter, currentTime, previousChapter, seek])

  const setVolume = useCallback(
    (vol: number) => {
      playerSettings.setVolume(vol)
      playerRef.current?.setVolume(vol)
    },
    [playerSettings]
  )

  const toggleMute = useCallback(() => {
    const newVolume = playerSettings.toggleMute()
    playerRef.current?.setVolume(newVolume)
  }, [playerSettings])

  const setPlaybackRate = useCallback(
    (rate: number) => {
      playbackRateRef.current = rate
      playerSettings.setPlaybackRate(rate)
      playerRef.current?.setPlaybackRate(rate)
      if (libraryItemRef.current?.id && typeof window !== 'undefined') {
        try {
          localStorage.setItem(`perBookPlaybackRate_${libraryItemRef.current.id}`, rate.toString())
        } catch {
          // Ignore localStorage quota or private browsing errors
        }
      }
    },
    [playerSettings]
  )

  const incrementPlaybackRate = useCallback(() => {
    const newRate = playerSettings.incrementPlaybackRate()
    playbackRateRef.current = newRate
    playerRef.current?.setPlaybackRate(newRate)
    if (libraryItemRef.current?.id && typeof window !== 'undefined') {
      try {
        localStorage.setItem(`perBookPlaybackRate_${libraryItemRef.current.id}`, newRate.toString())
      } catch {
        // Ignore localStorage quota or private browsing errors
      }
    }
  }, [playerSettings])

  const decrementPlaybackRate = useCallback(() => {
    const newRate = playerSettings.decrementPlaybackRate()
    playbackRateRef.current = newRate
    playerRef.current?.setPlaybackRate(newRate)
    if (libraryItemRef.current?.id && typeof window !== 'undefined') {
      try {
        localStorage.setItem(`perBookPlaybackRate_${libraryItemRef.current.id}`, newRate.toString())
      } catch {
        // Ignore localStorage quota or private browsing errors
      }
    }
  }, [playerSettings])

  // Synchronize audio equalizer preset & volume boost
  useEffect(() => {
    playerRef.current?.setEqualizerPreset(settings.equalizerPreset)
    if (settings.volumeBoost) {
      playerRef.current?.setVolumeBoost(settings.volumeBoost)
    }
  }, [settings.equalizerPreset, settings.volumeBoost])

  // Synchronize MediaSession API for OS-level background playback resilience
  useEffect(() => {
    if (typeof window === 'undefined' || !('mediaSession' in navigator)) return

    if (!displayTitle) {
      navigator.mediaSession.metadata = null
      navigator.mediaSession.playbackState = 'none'
      const actions: MediaSessionAction[] = ['play', 'pause', 'stop', 'seekbackward', 'seekforward', 'seekto']
      actions.forEach((action) => {
        try {
          navigator.mediaSession.setActionHandler(action, null)
        } catch {
          // Unsupported actions in some browser engines are safely ignored
        }
      })
      return
    }

    if (typeof MediaMetadata === 'function') {
      try {
        navigator.mediaSession.metadata = new MediaMetadata({
          title: displayTitle,
          artist: displayAuthor || 'Audiobookphile',
          album: currentChapter?.title || displayTitle,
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

    safeSetAction('play', () => playerRef.current?.play())
    safeSetAction('pause', () => playerRef.current?.pause())
    safeSetAction('stop', () => playerRef.current?.pause())
    safeSetAction('seekbackward', () => jumpBackward())
    safeSetAction('seekforward', () => jumpForward())
    safeSetAction('previoustrack', () => jumpToPreviousChapter())
    safeSetAction('nexttrack', () => jumpToNextChapter())
    safeSetAction('seekto', (details) => {
      if (typeof details.seekTime === 'number') {
        seek(details.seekTime)
      }
    })

    navigator.mediaSession.playbackState =
      playerState === PlayerState.PLAYING ? 'playing' : playerState === PlayerState.PAUSED ? 'paused' : 'none'

    if (duration > 0 && typeof navigator.mediaSession.setPositionState === 'function') {
      try {
        navigator.mediaSession.setPositionState({
          duration: Math.max(0, duration),
          playbackRate: Math.max(0.1, settings.playbackRate || 1),
          position: Math.min(Math.max(0, currentTime), duration),
        })
      } catch {
        // Ignore edge-case timestamp mismatch errors
      }
    }

    return () => {
      const actions: MediaSessionAction[] = [
        'play',
        'pause',
        'stop',
        'seekbackward',
        'seekforward',
        'previoustrack',
        'nexttrack',
        'seekto',
      ]
      actions.forEach((action) => {
        try {
          navigator.mediaSession.setActionHandler(action, null)
        } catch {
          // Unsupported actions in some browser engines are safely ignored
        }
      })
    }
  }, [
    displayTitle,
    displayAuthor,
    currentChapter?.title,
    playerState,
    duration,
    currentTime,
    settings.playbackRate,
    jumpBackward,
    jumpForward,
    jumpToPreviousChapter,
    jumpToNextChapter,
    seek,
  ])

  const closePlayer = useCallback(async () => {
    stopSyncInterval()
    await closeSession(
      () => playerRef.current?.getCurrentTime() ?? 0,
      () => playerRef.current?.getDuration() ?? 0
    )

    // Destroy player
    if (playerRef.current) {
      playerRef.current.destroy()
      playerRef.current = null
    }

    // Reset state
    setPlayerState(PlayerState.IDLE)
    setCurrentTime(0)
    setDuration(0)
    setBufferedTime(0)
    setSessionId(null)
    sessionIdRef.current = null
    setDisplayTitle(null)
    setDisplayAuthor(null)
    setChapters([])
    setPlayMethod(null)
    setIsHlsTranscode(false)
    setSleepTimerRemaining(null)
    audioTracksRef.current = []
    libraryItemRef.current = null
  }, [closeSession, stopSyncInterval])

  const startSleepTimer = useCallback((duration: number) => {
    playerRef.current?.setVolume(volumeRef.current)
    setSleepTimerRemaining(duration)
  }, [])

  const extendSleepTimer = useCallback((seconds: number) => {
    playerRef.current?.setVolume(volumeRef.current)
    setSleepTimerRemaining((prev) => (prev !== null ? prev + seconds : seconds))
  }, [])

  const stopSleepTimer = useCallback(() => {
    setSleepTimerRemaining(null)
    playerRef.current?.setVolume(volumeRef.current)
  }, [])

  return {
    state: {
      playerState,
      currentTime,
      duration,
      bufferedTime,
      volume: settings.volume,
      isHlsTranscode,
      playMethod,
      sessionId,
      displayTitle,
      displayAuthor,
      chapters,
      currentChapter,
      nextChapter,
      previousChapter,
      settings,
      sleepTimerRemaining,
    },
    controls: {
      load,
      play,
      pause,
      playPause,
      seek,
      jumpForward,
      jumpBackward,
      jumpToNextChapter,
      jumpToPreviousChapter,
      setVolume,
      toggleMute,
      setPlaybackRate,
      incrementPlaybackRate,
      decrementPlaybackRate,
      updateSettings: playerSettings.updateSettings,
      closePlayer,
      startSleepTimer,
      extendSleepTimer,
      stopSleepTimer,
    },
  }
}
