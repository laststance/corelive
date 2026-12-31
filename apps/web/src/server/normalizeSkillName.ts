/**
 * Brings a skill name into the form in which two names count as the same.
 * @param name - A name as it was typed or stored.
 * @returns The name without outer spaces, in lower case.
 * @example normalizeSkillName(' Git ') // => 'git'
 */
export function normalizeSkillName(name: string): string {
  return name.trim().toLowerCase()
}
