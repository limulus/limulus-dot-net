import type { MediaController } from 'media-chrome'
import { MediaAudioTrackMenu } from 'media-chrome/menu/media-audio-track-menu'

/**
 * media-chrome's audio track menu, taking its tracks from the media element. The original
 * parses them out of a space-separated attribute that does not encode the labels, so a
 * track named "Spanish (Mexico)" becomes two broken menu items.
 */
export class AudioLanguageMenu extends MediaAudioTrackMenu {
  attributeChangedCallback(name: string, oldValue: string | null, newValue: string | null) {
    if (name === 'mediaaudiotracklist') {
      const media = this.closest<MediaController>('media-controller')?.media
      this.mediaAudioTrackList = [...(media?.audioTracks ?? [])] as any[]
    } else {
      super.attributeChangedCallback(name, oldValue, newValue)
    }
  }
}

if (!customElements.get('audio-language-menu')) {
  customElements.define('audio-language-menu', AudioLanguageMenu)
}
