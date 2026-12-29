/**
 * Two names are the same exercise if this returns the same text for both.
 * `\s` is not used, because it misses U+0085 and includes U+FEFF, which is not a space.
 */
export function normaliseName(name: string): string {
  return (
    name
      .normalize('NFC')
      .toLowerCase()
      // Some letters have a single accented character only in lower case, so they are joined again.
      .normalize('NFC')
      .replace(/\p{White_Space}+/gu, ' ')
      .replace(/^ | $/g, '')
  );
}
