// `svgSprite()` as a preview runs it, in a browser, where svg-sprite cannot run: each
// sprite as the build that published the kit built it.

import type { JsonValue, PreviewHooks } from '@limulus/lemmon-shell'

/** The producers of `sprites`, each mark's content by its name. */
export default (sprites: JsonValue): PreviewHooks => ({
  marks: Object.entries(sprites as Record<string, string>).map(([name, html]) => ({
    name,
    produce: ({ marks }) => marks.map(() => html),
  })),
})
