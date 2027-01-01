/**
 * Tells which categories are the same one for the person, across the Macs and the website.
 *
 * Each place has its own number for a category. Two places can make "Home" at the same time, and after a sync
 * it is one. So each category that somebody makes gets a mark of its own here, and marks can be joined.
 */
export class Kinship {
  private readonly parents: number[] = []
  /** Where the writing of a deleted category went, by the person's own choice. */
  private readonly deletions: [from: number, into: number][] = []

  /** A mark for a category that was just made. */
  create(): number {
    return this.parents.push(this.parents.length) - 1
  }

  private root(mark: number): number {
    const parent = this.parents[mark]!
    return parent === mark ? mark : this.root(parent)
  }

  isSame(one: number, other: number): boolean {
    return this.root(one) === this.root(other)
  }

  join(one: number, other: number): void {
    this.parents[this.root(one)] = this.root(other)
  }

  /** The person deletes a category, or moves its writing, into another one.
   * @returns Whether they had deleted it somewhere before.
   */
  delete(from: number, into: number): boolean {
    const isAgain = this.deletions.some(([each]) => this.isSame(each, from))
    this.deletions.push([from, into])
    return isAgain
  }

  /** Whether the person's deletions lead from one of the places to another.
   * @param fallback - General, which takes the writing when two categories were deleted into each other.
   * @example kinship.leadsTo([work], general, general) // => true after Work was deleted into General
   */
  leadsTo(places: number[], to: number, fallback: number): boolean {
    const reached = new Set(places.map((place) => this.root(place)))
    let isCircle = false
    for (const place of reached)
      for (const [from, into] of this.deletions)
        if (this.isSame(from, place)) {
          isCircle ||= reached.has(this.root(into))
          // A set that grows while it is read also hands out the new ones.
          reached.add(this.root(into))
        }
    return reached.has(this.root(to)) || (isCircle && this.isSame(to, fallback))
  }
}
