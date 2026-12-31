/**
 * Compares two versions such as `0.33.0`, number by number; a missing number counts as 0.
 * A test version such as `0.34.0-beta.1` is older than its release and than a later test version.
 *
 * `ConfigManager` uses it for the format of config.json, and `applicationsFolder.ts` to keep the
 * newer of two apps.
 * @returns -1 when the first is older, 1 when it is newer, 0 when neither is
 * @example compareVersions('0.9.0', '0.33.0') // => -1
 */
export function compareVersions(version1: string, version2: string): number {
  const [release1 = '', test1 = ''] = version1.split(/-(.*)/)
  const [release2 = '', test2 = ''] = version2.split(/-(.*)/)
  const v1parts = release1.split('.').map(Number)
  const v2parts = release2.split('.').map(Number)

  for (let i = 0; i < Math.max(v1parts.length, v2parts.length); i++) {
    const v1part = v1parts[i] ?? 0
    const v2part = v2parts[i] ?? 0

    if (v1part < v2part) return -1
    if (v1part > v2part) return 1
  }

  if (test1 === test2) return 0
  // No name of a test version means the release itself.
  if (!test1 || !test2) return test1 ? -1 : 1
  return Math.sign(test1.localeCompare(test2, 'en', { numeric: true }))
}
