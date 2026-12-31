/**
 * Compares two versions such as `0.33.0`, number by number; a missing number counts as 0, and what
 * follows a hyphen, as in `0.34.0-beta.1`, does not count.
 *
 * `ConfigManager` uses it for the format of config.json, and `applicationsFolder.ts` to keep the
 * newer of two apps.
 * @returns -1 when the first is older, 1 when it is newer, 0 when neither is
 * @example compareVersions('0.9.0', '0.33.0') // => -1
 */
export function compareVersions(version1: string, version2: string): number {
  const [v1parts, v2parts] = [version1, version2].map((version) =>
    version.replace(/-.*/, '').split('.').map(Number),
  ) as [number[], number[]]

  for (let i = 0; i < Math.max(v1parts.length, v2parts.length); i++) {
    const v1part = v1parts[i] ?? 0
    const v2part = v2parts[i] ?? 0

    if (v1part < v2part) return -1
    if (v1part > v2part) return 1
  }

  return 0
}
