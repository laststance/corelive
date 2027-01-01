import { RELEASE_STAGE } from '@corelive/desktop-contract/release-stage'

/**
 * The stage of CoreLive beside its name, wherever the name is a mark, such as in a header.
 *
 * It is quiet, has no box, and is never larger than the name. Write a space before it, so that a screen
 * reader says "CoreLive Alpha". In a sentence the name stays alone, and a version uses `withStage`.
 * @returns The word, or nothing when CoreLive has no stage.
 * @example <span className="whitespace-nowrap font-semibold">CoreLive <StageLabel /></span>
 */
export function StageLabel() {
  return RELEASE_STAGE ? (
    <span className="text-[length:min(1em,0.8125rem)] font-normal text-muted-foreground">
      {RELEASE_STAGE}
    </span>
  ) : null
}
