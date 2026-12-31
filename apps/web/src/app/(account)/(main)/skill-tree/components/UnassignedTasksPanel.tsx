'use client'

import { X } from 'lucide-react'
import { useId, useRef, useState, type ComponentProps } from 'react'
import { match } from 'ts-pattern'

import { describeDayCount } from '@/app/(account)/(main)/home/_components/describeDayCount'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { useInitialEffect } from '@/hooks/use-initial-effect'
import { useUpdateEffect } from '@/hooks/use-update-effect'
import { useIsCoarsePointer } from '@/hooks/useIsCoarsePointer'
import { SORT_LINES_MAX } from '@/server/schemas/skillTree'

import type { SkillNodeId, SkillNodeName, TodoId } from '../lib/domain-types'
import { useRowChecks } from '../useRowChecks'
import type { LineSearch, UnsortedItem } from '../useUnsortedLines'

import { SkillNotice, type Notice } from './SkillNotice'
import { UnassignedTaskRow } from './UnassignedTaskRow'

/** Value of the entry that makes a new skill; the others are numbers. */
const NEW_SKILL = 'new'
/** The server is asked after a person stops typing. */
const SEARCH_AFTER_MS = 250

interface UnassignedTasksPanelProps {
  /** Element id, so the button that opens the panel can point at it. */
  id: string
  /** Every line without a skill that has been loaded, search results included. */
  tasks: UnsortedItem[]
  /** How many lines have no skill, loaded or not. */
  total: number
  /** Skills in the order of the tree; `depth` is 1 for one that stands in another. */
  skills: { id: SkillNodeId; name: SkillNodeName; depth: number }[]
  /** Whether the account has anything finished at all. */
  hasLines: boolean
  /** Checked lines. The page keeps them, so closing the panel throws nothing away. */
  checked: ReadonlyMap<TodoId, UnsortedItem>
  onCheckedChange: (tasks: UnsortedItem[], isChecked: boolean) => void
  /** The chosen skill, kept for the same reason. */
  skillId: SkillNodeId | null
  onSkillChange: (skillId: SkillNodeId) => void
  onNewSkill: () => void
  /** Whether a line can be dragged; over the tree, the panel leaves no skill to drag to. */
  canDrag: boolean
  /** Asks the server for lines with this text, because not all of them are here. */
  onSearch: (text: string) => void
  search: LineSearch
  /** Whether a line is being dragged; Escape then cancels the drag, not the panel. */
  isDragging: boolean
  /** Adds the lines in order; resolves when the lists are up to date. */
  onAssign: (nodeId: SkillNodeId, todoIds: TodoId[]) => Promise<unknown>
  notice: Notice | null
  /** The way back for "Add all by category", also after other changes. */
  addedAll: ComponentProps<typeof SkillNotice>['addedAll']
  onClose: () => void
}

/**
 * Lists the finished lines without a skill and adds checked ones to a skill.
 *
 * {@link SkillTreeView} shows it beside the tree, or over it where both have no room. It is the way for
 * a keyboard, a screen reader and a touch screen to do what a mouse can also do by dragging.
 * @example
 * <UnassignedTasksPanel id={panelId} tasks={tasks} total={128} skills={skills} … onClose={close} />
 */
export function UnassignedTasksPanel({
  id,
  tasks,
  total,
  skills,
  hasLines,
  checked,
  onCheckedChange,
  skillId,
  onSkillChange,
  onNewSkill,
  canDrag,
  onSearch,
  search,
  isDragging,
  onAssign,
  notice,
  addedAll,
  onClose,
}: UnassignedTasksPanelProps) {
  const headingId = useId()
  const allId = useId()
  const checkedId = useId()
  const isTouch = useIsCoarsePointer()
  const panelRef = useRef<HTMLElement>(null)
  const searchRef = useRef<HTMLInputElement>(null)
  const [searchText, setSearchText] = useState('')
  const [isSkillListOpen, setIsSkillListOpen] = useState(false)
  const [isAssigning, setIsAssigning] = useState(false)

  useInitialEffect(() => {
    // Focusing the field on a touch screen would open the keyboard over the list.
    const isTouchScreen = window.matchMedia('(pointer: coarse)').matches
    // Without a line there is no field, and Escape has to close the panel all the same.
    ;((isTouchScreen ? null : searchRef.current) ?? panelRef.current)?.focus()
    // The page still knows the text of a search before the panel was closed.
    onSearch('')
  })
  const [isWaitingToSearch, setIsWaitingToSearch] = useState(false)
  useUpdateEffect(() => {
    setIsWaitingToSearch(true)
    const timer = setTimeout(() => {
      onSearch(searchText.trim())
      setIsWaitingToSearch(false)
    }, SEARCH_AFTER_MS)
    return (): void => clearTimeout(timer)
  }, [searchText])

  // The server is asked a moment after the last letter.
  const isSearching = search.isSearching || isWaitingToSearch
  const query = searchText.trim().toLowerCase()
  const matchingTasks = tasks.filter(
    ({ text, category = '' }) =>
      text.toLowerCase().includes(query) ||
      category.toLowerCase().includes(query),
  )
  // They are added too, so nothing may hide them: no search, and no list that is loaded in parts.
  const shownIds = new Set(matchingTasks.map(({ id: taskId }) => taskId))
  const checkedElsewhere = [...checked.values()].filter(
    (task) => !shownIds.has(task.id),
  )
  const rows = [...checkedElsewhere, ...matchingTasks]
  const { listProps, checkRow } = useRowChecks(rows, onCheckedChange)
  // An account without lines to add has nothing to choose. After the last one the page stays as it is.
  const [hadLines, setHadLines] = useState(false)
  if (total > 0 && !hadLines) setHadLines(true)
  /** The rows that were there when more were asked for; the first new one takes the focus. */
  const rowsBeforeMore = useRef<ReadonlySet<TodoId> | null>(null)
  useUpdateEffect(() => {
    const before = rowsBeforeMore.current
    const newIndex = rows.findIndex((task) => !before?.has(task.id))
    if (before === null || newIndex === -1) return
    panelRef.current
      ?.querySelectorAll<HTMLElement>('li [role="checkbox"]')
      [newIndex]?.focus()
    rowsBeforeMore.current = null
  }, [rows.length])
  // The chosen skill can be removed while the panel is open.
  const skill = skills.find((candidate) => candidate.id === skillId)
  const isAllChecked = matchingTasks.every((task) => checked.has(task.id))

  const handleAssign = async (): Promise<void> => {
    if (checked.size === 0 || isAssigning) return
    if (!skill) {
      // The missing answer, instead of a button that does nothing.
      if (skills.length > 0) setIsSkillListOpen(true)
      else onNewSkill()
      return
    }
    setIsAssigning(true)
    await onAssign(skill.id, [...checked.keys()])
    setIsAssigning(false)
  }

  const renderRow = (task: UnsortedItem, index: number) => (
    <UnassignedTaskRow
      key={task.id}
      task={task}
      canDrag={canDrag}
      isChecked={checked.has(task.id)}
      onCheckedChange={(isChecked) => checkRow(index, isChecked)}
    />
  )

  return (
    <aside
      ref={panelRef}
      id={id}
      tabIndex={-1}
      aria-labelledby={headingId}
      onKeyDownCapture={(event) => {
        // The button is a long way back from a line further down. The choice of a skill would open its menu
        // with the same key, so it must not get it.
        if (event.key !== 'Enter' || !(event.metaKey || event.ctrlKey)) return
        event.preventDefault()
        event.stopPropagation()
        void handleAssign()
      }}
      onKeyDown={(event) => {
        // An open skill select has already handled its own Escape.
        if (event.key !== 'Escape' || event.defaultPrevented || isDragging)
          return
        // The first Escape empties the search, like in every search field.
        if (event.target === searchRef.current && searchText !== '') {
          event.preventDefault()
          setSearchText('')
          return
        }
        onClose()
      }}
      className="absolute inset-0 z-10 flex flex-col bg-background outline-none lg:static lg:w-[26rem] lg:shrink-0 lg:border-l"
    >
      <div className="flex items-center justify-between gap-2 px-4 pt-3 sm:px-6 lg:px-4">
        <div className="flex min-w-0 items-baseline gap-2">
          <h2 id={headingId} className="type-h3">
            Finished lines without a skill
          </h2>
          <span className="type-small font-mono tabular-nums text-muted-foreground">
            {total.toLocaleString('en-US')}
          </span>
        </div>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="-mr-2"
          aria-label="Close finished lines without a skill"
          onClick={onClose}
        >
          <X />
        </Button>
      </div>
      {hadLines || notice !== null ? (
        <div className="space-y-3 border-b px-4 pb-4 pt-1 sm:px-6 lg:px-4">
          <SkillNotice notice={notice} addedAll={addedAll}>
            <p>
              {canDrag && !isTouch && skills.length > 0
                ? 'Check lines and add them to a skill, or drag them there.'
                : 'Check lines, then add them to a skill.'}
            </p>
          </SkillNotice>
          <Input
            ref={searchRef}
            type="search"
            aria-label="Search finished lines without a skill"
            placeholder="Search lines or a category"
            // The server takes no longer text.
            maxLength={200}
            value={searchText}
            onChange={(event) => setSearchText(event.target.value)}
          />
          <div className="flex flex-wrap gap-2">
            {skills.length === 0 ? (
              <Button
                type="button"
                variant="outline"
                className="min-w-0 flex-1"
                onClick={onNewSkill}
              >
                Add a skill first
              </Button>
            ) : (
              <Select
                open={isSkillListOpen}
                onOpenChange={setIsSkillListOpen}
                value={skill ? String(skill.id) : ''}
                onValueChange={(value) => {
                  if (value === NEW_SKILL) onNewSkill()
                  else if (value !== '') onSkillChange(Number(value))
                }}
              >
                <SelectTrigger
                  aria-label="Skill"
                  className="min-w-0 flex-1 max-[359px]:basis-full"
                >
                  <SelectValue placeholder="Choose a skill…" />
                </SelectTrigger>
                <SelectContent className="max-w-[calc(100vw-2rem)]">
                  {skills.map((option) => (
                    <SelectItem
                      key={option.id}
                      value={String(option.id)}
                      className={option.depth > 0 ? 'pl-6' : undefined}
                    >
                      {option.name}
                    </SelectItem>
                  ))}
                  <SelectItem value={NEW_SKILL}>New skill…</SelectItem>
                </SelectContent>
              </Select>
            )}
            <Button
              type="button"
              // Stays focusable, so the keyboard position survives a change.
              aria-disabled={checked.size === 0 || isAssigning}
              // Faded by its color, not its opacity: that would fade the focus ring too.
              className="aria-disabled:bg-primary/50 aria-disabled:cursor-not-allowed max-[359px]:w-full"
              onClick={() => void handleAssign()}
            >
              {isAssigning ? 'Adding…' : getAddLabel(checked.size)}
            </Button>
          </div>
        </div>
      ) : null}
      {rows.length > 0 ? (
        <div className="min-h-0 flex-1 scroll-p-1 overflow-y-auto px-4 pb-4 sm:px-6 lg:px-4">
          {matchingTasks.length > 1 ? (
            <div className="pointer-coarse:min-h-11 flex min-h-9 items-center gap-3 border-b">
              <Checkbox
                id={allId}
                checked={
                  isAllChecked ||
                  (matchingTasks.some((task) => checked.has(task.id)) &&
                    'indeterminate')
                }
                onCheckedChange={(value) =>
                  onCheckedChange(matchingTasks, value === true)
                }
                className="pointer-coarse:after:absolute pointer-coarse:after:-inset-[15px] relative"
              />
              <label htmlFor={allId} className="type-small flex-1 py-2">
                Check all {matchingTasks.length} shown
              </label>
              {checked.size > 0 ? (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="-mr-2"
                  onClick={() => {
                    onCheckedChange([...checked.values()], false)
                    searchRef.current?.focus()
                  }}
                >
                  Uncheck {checked.size.toLocaleString('en-US')}
                </Button>
              ) : null}
            </div>
          ) : null}
          <div {...listProps}>
            {checkedElsewhere.length > 0 ? (
              <section aria-labelledby={checkedId}>
                <h3
                  id={checkedId}
                  className="type-small pt-3 text-muted-foreground"
                >
                  Checked before
                </h3>
                <ul>{checkedElsewhere.map(renderRow)}</ul>
                <h3 className="type-small pt-4 text-muted-foreground">
                  {query === '' ? 'All' : 'Found'}
                </h3>
              </section>
            ) : null}
            <ul aria-label="Finished lines without a skill">
              {matchingTasks.map((task, index) =>
                renderRow(task, checkedElsewhere.length + index),
              )}
            </ul>
          </div>
          <MoreLines
            search={search}
            isSearching={isSearching}
            onLoadMore={() => {
              rowsBeforeMore.current = new Set(rows.map((task) => task.id))
              search.onLoadMore?.()
            }}
          />
        </div>
      ) : (
        <NoLines
          hasLines={hasLines}
          total={total}
          search={search}
          isSearching={isSearching}
        />
      )}
    </aside>
  )
}

/** Names the button that adds the checked lines.
 * @example getAddLabel(2) // => 'Add 2 finished lines'
 */
function getAddLabel(checkedCount: number): string {
  return checkedCount === 0 ? 'Add' : `Add ${describeDayCount(checkedCount)}`
}

/** Says why the list of {@link UnassignedTasksPanel} is empty, and asks again when a search failed.
 * @param hasLines - Whether the account has anything finished at all.
 * @param total - Finished lines without a skill, also the ones that a search leaves out.
 * @param isSearching - Whether the server is asked, or is about to be.
 * @example <NoLines hasLines total={0} search={search} isSearching={false} />
 */
function NoLines({
  hasLines,
  total,
  search: { hasSearchFailed, onRetrySearch },
  isSearching,
}: Pick<UnassignedTasksPanelProps, 'hasLines' | 'total' | 'search'> & {
  isSearching: boolean
}) {
  return (
    <div className="space-y-4 p-8 text-center text-sm text-muted-foreground">
      <p role="status">
        {match({
          hasLines,
          isEmpty: total === 0,
          hasSearchFailed,
          isSearching,
        })
          .with({ hasLines: false }, () => 'Nothing is finished yet.')
          .with({ isEmpty: true }, () => 'Every finished line has a skill.')
          .with(
            { hasSearchFailed: true },
            () => 'The search did not work. Check your connection.',
          )
          .with({ isSearching: true }, () => 'Searching…')
          .otherwise(() => 'No finished line without a skill matches.')}
      </p>
      {hasSearchFailed && total > 0 ? (
        <Button type="button" variant="outline" onClick={onRetrySearch}>
          Search again
        </Button>
      ) : null}
    </div>
  )
}

/** Shows below the lines of {@link UnassignedTasksPanel} that there are more, or why there are not.
 * @param isSearching - Whether the server is asked, or is about to be.
 * @param onLoadMore - Asks for the next lines.
 * @example <MoreLines search={search} isSearching={false} onLoadMore={loadMore} />
 */
function MoreLines({
  search,
  isSearching,
  onLoadMore,
}: {
  search: LineSearch
  isSearching: boolean
  onLoadMore: () => void
}) {
  const { isLoadingMore } = search
  return (
    <>
      {search.hasSearchFailed ? (
        <div className="mt-4 flex flex-wrap items-center gap-3">
          <p role="status" className="type-small text-muted-foreground">
            There may be more. The search did not work.
          </p>
          <Button
            type="button"
            variant="outline"
            onClick={search.onRetrySearch}
          >
            Search again
          </Button>
        </div>
      ) : null}
      {isSearching ? (
        <p role="status" className="type-small mt-4 text-muted-foreground">
          Searching for more…
        </p>
      ) : null}
      {search.hasMoreFailed && !isLoadingMore ? (
        <p role="status" className="type-small mt-4 text-destructive">
          More lines could not load. Try again.
        </p>
      ) : null}
      {search.onLoadMore && !isSearching ? (
        <Button
          type="button"
          variant="outline"
          className="mt-4 w-full"
          aria-disabled={isLoadingMore}
          onClick={() => {
            if (!isLoadingMore) onLoadMore()
          }}
        >
          {isLoadingMore
            ? 'Loading…'
            : `Show ${Math.min(search.moreCount, SORT_LINES_MAX)} more`}
        </Button>
      ) : null}
    </>
  )
}
