/** Whether the screen the page is on can show HDR. */
export const isHdrScreen = (): boolean => matchMedia('(dynamic-range: high)').matches

/**
 * Keeps the levels made for the screen: HDR ones on an HDR screen, SDR ones on any other. A
 * stream with none for the screen keeps them all.
 */
export const levelsForScreen = <T extends { videoRange: string }>(
  levels: T[],
  hdrScreen: boolean
): T[] => {
  const matching = levels.filter(({ videoRange }) => (videoRange !== 'SDR') === hdrScreen)
  return matching.length > 0 ? matching : levels
}
