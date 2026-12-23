import type * as cognito from 'aws-cdk-lib/aws-cognito'
import { readFileSync } from 'node:fs'

/**
 * The limulus.net look for Cognito's managed login pages, from the custom properties in
 * `www/_includes/css/main.css`. Managed login takes colors, corners and images, but no
 * fonts, CSS or text. Colors are RRGGBBAA, as its settings write them.
 */
interface Palette {
  page: string
  card: string
  border: string
  text: string
  muted: string
  field: string
  buttonHover: string
  buttonText: string
}

const LIGHT: Palette = {
  page: 'f3f3f3ff',
  card: 'f6f6f6ff',
  border: '999999ff',
  text: '333333ff',
  muted: '666666ff',
  field: 'ffffffff',
  buttonHover: '555555ff',
  buttonText: 'ffffffff',
}

const DARK: Palette = {
  page: '0d1117ff',
  card: '20212cff',
  border: '444444ff',
  text: 'c9d1d9ff',
  muted: '9da7b1ff',
  field: '0d1117ff',
  buttonHover: 'f0f3f6ff',
  buttonText: '0d1117ff',
}

/** `--card-border-radius`: two thirds of a rem, at the site's 20px. */
const CORNER = 13

const modes = (of: (palette: Palette) => object) => ({
  lightMode: of(LIGHT),
  darkMode: of(DARK),
})

export const brandingSettings = {
  categories: {
    form: {
      displayGraphics: true,
      location: { horizontal: 'CENTER', vertical: 'CENTER' },
    },
    global: {
      colorSchemeMode: 'DYNAMIC',
      pageHeader: { enabled: false },
      pageFooter: { enabled: false },
      spacingDensity: 'REGULAR',
    },
  },
  componentClasses: {
    buttons: { borderRadius: CORNER },
    input: {
      borderRadius: CORNER,
      ...modes((p) => ({
        defaults: { backgroundColor: p.field, borderColor: p.border },
        placeholderColor: p.muted,
      })),
    },
    inputDescription: modes((p) => ({ textColor: p.muted })),
    inputLabel: modes((p) => ({ textColor: p.text })),
    divider: modes((p) => ({ borderColor: p.border })),
    focusState: modes((p) => ({ borderColor: p.text })),
    link: modes((p) => ({
      defaults: { textColor: p.text },
      hover: { textColor: p.muted },
    })),
    optionControls: modes((p) => ({
      defaults: { backgroundColor: p.field, borderColor: p.border },
      selected: { backgroundColor: p.text, foregroundColor: p.buttonText },
    })),
  },
  components: {
    favicon: { enabledTypes: ['SVG'] },
    form: {
      backgroundImage: { enabled: false },
      borderRadius: CORNER,
      logo: { enabled: true, formInclusion: 'IN', location: 'CENTER', position: 'TOP' },
      ...modes((p) => ({ backgroundColor: p.card, borderColor: p.border })),
    },
    pageBackground: {
      image: { enabled: false },
      ...modes((p) => ({ color: p.page })),
    },
    pageText: modes((p) => ({
      bodyColor: p.text,
      descriptionColor: p.text,
      headingColor: p.text,
    })),
    primaryButton: modes((p) => ({
      defaults: { backgroundColor: p.text, textColor: p.buttonText },
      hover: { backgroundColor: p.buttonHover, textColor: p.buttonText },
      active: { backgroundColor: p.buttonHover, textColor: p.buttonText },
    })),
    secondaryButton: modes((p) => ({
      defaults: { backgroundColor: p.card, borderColor: p.text, textColor: p.text },
      hover: { backgroundColor: p.page, borderColor: p.text, textColor: p.text },
      active: { backgroundColor: p.page, borderColor: p.text, textColor: p.text },
    })),
  },
}

/**
 * The site's logo, without the xlink namespace it declares and does not use, which is not
 * among the attributes Cognito lists as taken in an SVG.
 */
const logo = readFileSync(
  new URL('../../www/assets/svg/common/ldn.svg', import.meta.url),
  'utf8'
)
  .replace(/\s+xmlns:xlink="[^"]*"/, '')
  .replace('width="1000"', 'width="96"')
  .replace('height="1000"', 'height="96"')

export const brandingAssets: cognito.CfnManagedLoginBranding.AssetTypeProperty[] = (
  ['FORM_LOGO', 'FAVICON_SVG'] as const
).flatMap((category) =>
  (['LIGHT', 'DARK'] as const).map((colorMode) => ({
    category,
    colorMode,
    extension: 'SVG',
    bytes: Buffer.from(logo).toString('base64'),
  }))
)
