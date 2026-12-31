/**
 * Brings a skill name into the form in which two names count as the same.
 * @param name - A name as it was typed or stored.
 * @returns The name without outer spaces, in lower case. A letter and its mark become one
 *   character: macOS file names keep them apart.
 * @example normalizeSkillName(' Git ') // => 'git'
 */
export function normalizeSkillName(name: string): string {
  // Some letters get a character of their own only as small ones.
  return name.trim().toLowerCase().normalize('NFC')
}
