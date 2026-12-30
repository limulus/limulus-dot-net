// media-tracks declares these in a file its package does not export.
interface HTMLMediaElement {
  audioTracks: import('media-tracks').AudioTrackList
  addAudioTrack(
    kind: string,
    label?: string,
    language?: string
  ): import('media-tracks').AudioTrack
}

interface HTMLVideoElement {
  webkitCurrentPlaybackTargetIsWireless?: boolean
}
