import { describe, expect, it } from 'vitest'

import { levelsForScreen } from './dynamic-range'

describe('levelsForScreen', () => {
  const hlg = { videoRange: 'HLG' }
  const pq = { videoRange: 'PQ' }
  const sdr = { videoRange: 'SDR' }

  it('keeps only the HDR levels on an HDR screen', () => {
    expect(levelsForScreen([hlg, sdr, pq], true)).toEqual([hlg, pq])
  })

  it('keeps only the SDR levels on an SDR screen', () => {
    expect(levelsForScreen([hlg, sdr, pq], false)).toEqual([sdr])
  })

  it('keeps every level of a stream with none for the screen', () => {
    expect(levelsForScreen([sdr, sdr], true)).toEqual([sdr, sdr])
    expect(levelsForScreen([hlg, pq], false)).toEqual([hlg, pq])
  })
})
