/**
 * Picks the option in the first of the viewer's languages that any option speaks. An exact
 * match (`es-MX`) wins over one in the same language from elsewhere (`es-ES`).
 */
export const findPreferredLanguage = <T extends { lang?: string }>(
  options: T[],
  viewerLanguages: readonly string[]
): T | undefined => {
  for (const viewerLanguage of viewerLanguages) {
    const wanted = viewerLanguage.toLowerCase()
    const match =
      options.find(({ lang }) => lang?.toLowerCase() === wanted) ??
      options.find(({ lang }) => primarySubtag(lang) === primarySubtag(wanted))
    if (match) return match
  }
  return undefined
}

const primarySubtag = (lang?: string): string | undefined =>
  lang?.toLowerCase().split('-')[0]
