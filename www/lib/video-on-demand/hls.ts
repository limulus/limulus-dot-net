import Hls, { Level } from 'hls.js'
import pFilter from 'p-filter'

import { VideoOnDemand } from '.'
import { VODEvent } from './VODEvent'
import { isHdrScreen, levelsForScreen } from './dynamic-range'
import { findPreferredLanguage } from './preferred-language'

export const createHlsAndBindEvents = (
  vodEl: VideoOnDemand,
  videoEl: HTMLVideoElement
): Hls | null => {
  if (!Hls.isSupported()) return null

  const hls = new Hls({
    autoStartLoad: false,
    // Without a preference, hls.js starts in SDR on an HDR screen too.
    videoPreference: { preferHDR: isHdrScreen() },
  })

  // Load the HLS stream when the video starts playing. Only needed if autoStartLoad is
  // false.
  const loadOnPlay = () => {
    hls.startLoad()
    videoEl.removeEventListener('play', loadOnPlay)
  }
  videoEl.addEventListener('play', loadOnPlay)

  hls.on(Hls.Events.ERROR, (event, data) => {
    vodEl.dispatchEvent(
      new VODEvent('error', vodEl.getAttribute('vod')!, { fromHlsJS: true, event, data })
    )
  })

  hls.on(Hls.Events.LEVEL_SWITCHED, (event, data) => {
    vodEl.dispatchEvent(
      new VODEvent('hls-level-switched', vodEl.getAttribute('vod')!, {
        fromHlsJS: true,
        event,
        data,
      })
    )
  })

  bindAudioTracks(hls, videoEl)
  keepSubtitlesShowing(hls, videoEl)

  return hls
}

/**
 * Lists the stream's audio languages as the video element's `audioTracks`, as a browser
 * playing HLS natively does, and plays the one enabled there. The first is the viewer's
 * language where the stream has it, else the stream's default.
 */
const bindAudioTracks = (hls: Hls, videoEl: HTMLVideoElement) => {
  const playEnabledTrack = () => {
    const enabled = [...videoEl.audioTracks].find((track) => track.enabled)
    // By name and language, not index: each audio group has its own copy of every language.
    if (!enabled) return
    // Without `flushImmediate`, the old language plays on until its buffer runs out.
    hls.setAudioOption({
      name: enabled.label,
      lang: enabled.language,
      flushImmediate: true,
    })
  }

  hls.on(Hls.Events.MANIFEST_PARSED, (_event, { audioTracks, subtitleTracks }) => {
    const languages = audioTracks.filter(
      ({ name, lang }, index) =>
        index ===
        audioTracks.findIndex((track) => track.name === name && track.lang === lang)
    )
    if (languages.length < 2) return

    const initial =
      findPreferredLanguage(languages, navigator.languages) ??
      languages.find((track) => track.default) ??
      languages[0]

    languages.forEach((language, index) => {
      const kind = language.default ? 'main' : 'alternative'
      const track = videoEl.addAudioTrack(kind, language.name, language.lang)
      track.id = `${index}`
      track.enabled = language === initial
    })

    // Subtitles start in the same language as the audio. With none in it, the stream's
    // default subtitles show, as they do for a stream with one audio language.
    const subtitles = findPreferredLanguage(subtitleTracks, [initial.lang ?? ''])
    if (subtitles) hls.setSubtitleOption({ name: subtitles.name, lang: subtitles.lang })

    playEnabledTrack()
    videoEl.audioTracks.addEventListener('change', playEnabledTrack)
  })
}

/**
 * Keeps the subtitles hls.js turns on showing in Safari too. When hls.js adds its subtitle
 * tracks, WebKit turns them off to apply the system's caption setting, and hls.js takes that
 * for the viewer's choice. This turns them back on at that first change. hls.js adds the
 * tracks when playback starts, and again when it recovers from a media error.
 */
const keepSubtitlesShowing = (hls: Hls, videoEl: HTMLVideoElement) => {
  const { textTracks } = videoEl

  const showSelectedTrack = () => {
    if (!textTracks.length) return
    textTracks.removeEventListener('change', showSelectedTrack)
    const selected = hls.subtitleTrack
    if (selected !== -1) hls.subtitleTrack = selected
  }
  const showAtNextChange = () => textTracks.addEventListener('change', showSelectedTrack)

  hls.on(Hls.Events.SUBTITLE_TRACKS_UPDATED, showAtNextChange)
  hls.on(Hls.Events.MEDIA_ATTACHED, showAtNextChange)
}

/**
 * Returns the available quality levels based on the video codec, what is supported by the
 * browser, and whether the screen shows HDR.
 */
export const availableQualityLevels = async (levels: Level[]): Promise<Level[]> =>
  uniqueHeights(
    levelsForScreen(
      await onlySupportedLevels(rankLevelsByVideoCodec(levels)),
      isHdrScreen()
    )
  )

/**
 * Sorts levels by video codec ranking (prefer higher efficiency codecs)
 */
const rankLevelsByVideoCodec = (levels: Level[]): Level[] => {
  const videoCodecRanking = new Map<string, number>([
    ['hvc1', 0],
    ['avc1', 100],
  ])

  const getVideoCodecRanking = (codec: string): number => {
    const ranking = videoCodecRanking.get(codec.split('.')[0])
    return ranking ?? 1000
  }

  return levels
    .filter((level) => level.videoCodec !== undefined)
    .sort((a, b) => {
      const aCodecRanking = getVideoCodecRanking(a.videoCodec!)
      const bCodecRanking = getVideoCodecRanking(b.videoCodec!)
      if (aCodecRanking !== bCodecRanking) return aCodecRanking - bCodecRanking
      return 0
    })
}

/**
 * Filter out unsupported levels
 */
const onlySupportedLevels = async (levels: Level[]): Promise<Level[]> => {
  return await pFilter(levels, async (level) => {
    try {
      const info = await navigator.mediaCapabilities.decodingInfo({
        type: 'media-source',
        video: {
          contentType: `video/mp4; codecs="${level.videoCodec}"`,
          bitrate: level.bitrate,
          framerate: level.frameRate,
          width: level.width,
          height: level.height,
        },
      })
      return info.supported
    } catch {
      console.debug('decodingInfo failed', level)
      return false
    }
  })
}

/**
 * Filter out levels with duplicate heights.
 */
const uniqueHeights = (levels: Level[]): Level[] => {
  const seenHeights = new Set<number>()

  return levels.filter((level) => {
    if (seenHeights.has(level.height)) return false
    seenHeights.add(level.height)
    return true
  })
}
