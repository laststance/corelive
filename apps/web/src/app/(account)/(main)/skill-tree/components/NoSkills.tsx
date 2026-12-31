import { Button } from '@/components/ui/button'

/**
 * Stands in the place of the tree when a person has removed every skill.
 *
 * {@link SkillTreeView} shows it. "Add skill" stands above it already, so here is the short way: one skill
 * for each category.
 * @param isStarting - Whether the skills are being made.
 * @param onStart - Makes them.
 * @example <NoSkills isStarting={false} onStart={start} />
 */
export function NoSkills({
  isStarting,
  onStart,
}: {
  isStarting: boolean
  onStart: () => void
}) {
  return (
    <div className="space-y-4">
      <div className="space-y-1">
        <h2 className="type-h3">No skills yet.</h2>
        <p className="text-sm text-muted-foreground">
          Add one to gather your finished lines, or start with your categories.
        </p>
      </div>
      <Button
        type="button"
        aria-disabled={isStarting}
        onClick={() => {
          if (!isStarting) onStart()
        }}
      >
        {isStarting ? 'Making skills…' : 'Make a skill for each category'}
      </Button>
    </div>
  )
}
