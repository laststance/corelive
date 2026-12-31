/**
 * Applies a setting to the Mac and saves it, or leaves both as they were.
 *
 * The switches for the Dock icon and the menu bar go back when their setting cannot be saved. An
 * icon that changed all the same would contradict them, and pressing again would send the same value.
 * `main.ts` calls it for both.
 * @param setting.before - The value that counts until now.
 * @param setting.next - The value that was asked for.
 * @param setting.apply - Changes the Mac; false when it could not.
 * @param setting.save - Writes the value to config.json; false when it could not.
 * @returns Whether the new value counts now and after a restart.
 * @example await applyAndSave({ before: false, next: true, apply: hideDockIcon, save }) // => true
 */
export async function applyAndSave<T>({
  before,
  next,
  apply,
  save,
}: {
  before: T
  next: T
  apply: (value: T) => boolean | Promise<boolean>
  save: (value: T) => boolean
}): Promise<boolean> {
  if (!(await apply(next))) return false
  if (save(next)) return true
  // The memory of the settings holds the new value also when the file could not be written.
  save(before)
  await apply(before)
  return false
}
