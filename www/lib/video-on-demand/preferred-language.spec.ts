import { describe, expect, it } from 'vitest'

import { findPreferredLanguage } from './preferred-language'

describe('findPreferredLanguage', () => {
  const english = { lang: 'en-US' }
  const mexicanSpanish = { lang: 'es-MX' }
  const spanish = { lang: 'es-ES' }

  it('finds the exact language, ignoring case', () => {
    expect(findPreferredLanguage([english, spanish, mexicanSpanish], ['es-mx'])).toBe(
      mexicanSpanish
    )
  })

  it('falls back to the same language from another region', () => {
    expect(findPreferredLanguage([english, mexicanSpanish], ['es-AR'])).toBe(mexicanSpanish)
    expect(findPreferredLanguage([english, mexicanSpanish], ['es'])).toBe(mexicanSpanish)
  })

  it('goes through the viewer’s languages in order', () => {
    expect(findPreferredLanguage([mexicanSpanish, english], ['fr-CA', 'en-CA', 'es'])).toBe(
      english
    )
  })

  it('finds nothing when no option is in a language of the viewer’s', () => {
    expect(findPreferredLanguage([english, mexicanSpanish], ['fr'])).toBeUndefined()
    expect(findPreferredLanguage([{}], ['en'])).toBeUndefined()
  })
})
