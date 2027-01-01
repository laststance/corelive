'use client'

import type { WorkspaceCommand } from '@corelive/desktop-contract/offline-workspace-v2'
import { createCategoryHierarchy } from '@corelive/live-editor/categoryHierarchy'
import { isEditorComposing } from '@corelive/live-editor/keep-line'
import { Button } from '@corelive/live-editor/ui/button'
import { CommandItem } from '@corelive/live-editor/ui/command'
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@corelive/live-editor/ui/popover'
import { ChevronDown, ChevronLeft, Plus, Settings2 } from 'lucide-react'
import { useMemo, useRef, useState } from 'react'
import { flushSync } from 'react-dom'

import { useMenuFocus } from '../noteKeyboard'

import type { CategoryCommandOutcome } from './categoryCopy'
import { CategoryList, type PickerCategory } from './CategoryList'
import {
  CategoryManagementPanel,
  type CategoryPanelMode,
} from './CategoryManagementPanel'
import { ColorDot } from './ColorDot'
import { focusOnMount } from './focusOnMount'

interface SharedCategoryPickerProps {
  categories: PickerCategory[]
  activeCategoryId: string | null
  onCategoryValueChange: (value: string) => void
  isLoading?: boolean
  isError?: boolean
  onRetry?: () => void
  /**
   * Sends one category command to main (create/rename/recolor/reparent/delete). When set,
   * the footer offers Create and Manage, which work offline.
   */
  onCategoryCommand?: (
    command: WorkspaceCommand,
  ) => Promise<CategoryCommandOutcome>
  /** A new category was made and is selected now, so the writer goes on in its note. */
  onCreated?: () => void
  triggerRef?: React.RefObject<HTMLButtonElement | null>
  /**
   * Trigger name for an active category that `categories` leaves out on purpose (a migration
   * placeholder): it stays named on the trigger but is never offered for selection or editing.
   */
  unlistedActiveCategoryName?: string
}

/**
 * Lets writing surfaces search parent/child paths, create categories and open their shared manager.
 *
 * @param categories - Current category rows; pending IDs remain visible but unselectable.
 * @param unlistedActiveCategoryName - Trigger name when the active category is deliberately absent from `categories`.
 * @example
 * <SharedCategoryPicker categories={categories} activeCategoryId="0b1f…" onCategoryValueChange={setCategory} />
 */
export function SharedCategoryPicker({
  categories,
  activeCategoryId,
  unlistedActiveCategoryName,
  onCategoryValueChange,
  isLoading = false,
  isError = false,
  onRetry,
  onCategoryCommand,
  onCreated,
  triggerRef: externalTriggerRef,
}: SharedCategoryPickerProps) {
  const internalTriggerRef = useRef<HTMLButtonElement>(null)
  const triggerRef = externalTriggerRef ?? internalTriggerRef
  const [state, setState] = useState<{
    open: boolean
    /** `manage` lists categories to edit; the others are the inline forms. */
    panel: CategoryPanelMode | 'manage' | null
    /** How often the menu was opened. Each time has a new list, see {@link CategoryList}. */
    opening: number
  }>({ open: false, panel: null, opening: 0 })
  /** What became of a deleted category, above the list that it is missing from. */
  const [notice, setNotice] = useState<string | null>(null)
  const closing = useMenuFocus(state.open)
  const hierarchy = useMemo(
    () => createCategoryHierarchy(categories),
    [categories],
  )
  const active =
    activeCategoryId === null ? undefined : hierarchy.byId.get(activeCategoryId)
  // An unlisted active category (a migration placeholder) keeps its name on the trigger only.
  const activePath = active
    ? (hierarchy.paths.get(active.id) ?? active.name)
    : (unlistedActiveCategoryName ?? 'No categories')
  const activeParent = active?.parentId
    ? hierarchy.byId.get(active.parentId)
    : undefined
  /** Shows a form in the menu, so that a refusal can keep what was typed. */
  const openPanel = (panel: typeof state.panel): void =>
    setState((current) => ({ ...current, panel }))
  // A finished create already selected the new category in main; closing returns to the list.
  const closePanel = (): void => openPanel(null)
  return (
    <>
      <Popover
        open={state.open}
        onOpenChange={(open) => {
          setNotice(null)
          // The form stays while the menu fades out.
          setState((current) => ({
            open,
            panel: open ? null : current.panel,
            opening: current.opening + (open ? 1 : 0),
          }))
        }}
      >
        <PopoverTrigger asChild>
          <Button
            ref={triggerRef}
            variant="ghost"
            role="combobox"
            aria-expanded={state.open}
            aria-label={`Writing category: ${activePath}`}
            title={activePath}
            className="max-w-full min-w-0 shrink gap-2 px-3 text-[15px] aria-expanded:bg-accent"
          >
            <span className="flex min-w-0 items-center gap-1">
              {activeParent && (
                <span className="max-w-16 truncate font-normal text-muted-foreground max-[400px]:hidden">
                  {activeParent.name} /
                </span>
              )}
              <span className="min-w-0 truncate">
                {active?.removed
                  ? `${active.name} (deleted)`
                  : (active?.name ??
                    unlistedActiveCategoryName ??
                    (isLoading ? 'Loading categories…' : 'No categories'))}
              </span>
            </span>
            <ChevronDown
              className="size-3.5 shrink-0 text-muted-foreground"
              aria-hidden="true"
            />
          </Button>
        </PopoverTrigger>
        <PopoverContent
          align="start"
          collisionPadding={8}
          {...closing}
          // An answer can still change what stands in the menu while it fades out. Nothing in it may take the focus then.
          inert={!state.open}
          onEscapeKeyDown={(event) => {
            if (event.isComposing || event.keyCode === 229)
              event.preventDefault()
          }}
          className="max-h-[var(--radix-popover-content-available-height)] w-80 max-w-[calc(100vw-1rem)] scroll-py-3 overflow-y-auto p-0"
          onFocus={({ target }) => {
            // Tab goes from the last control back to the first without scrolling to it. A click must not
            // scroll: the button would move away before the pointer is released.
            if (target.matches(':focus-visible'))
              target.scrollIntoView({ block: 'nearest' })
          }}
          onKeyDownCapture={(event) => {
            if (
              isEditorComposing(event) &&
              (event.key === 'Enter' ||
                event.key === 'Escape' ||
                event.keyCode === 229)
            ) {
              event.preventDefault()
              event.stopPropagation()
            }
          }}
        >
          {state.panel === 'manage' ? (
            <div className="p-1">
              <div className="flex items-center gap-1 pb-1">
                <Button
                  ref={focusOnMount}
                  variant="ghost"
                  size="icon"
                  aria-label="Back"
                  title="Back"
                  onClick={closePanel}
                >
                  <ChevronLeft aria-hidden="true" />
                </Button>
                <h2 className="text-sm font-medium">Manage categories</h2>
              </div>
              {hierarchy.ordered
                .filter((category) => !category.removed)
                .map((category) => (
                  <Button
                    key={category.id}
                    variant="ghost"
                    className="h-auto min-h-9 w-full justify-start text-left font-normal whitespace-normal pointer-coarse:min-h-11"
                    onClick={() =>
                      setState((current) => ({
                        ...current,
                        panel: { kind: 'edit', categoryId: category.id },
                      }))
                    }
                  >
                    <ColorDot color={category.color} />
                    {hierarchy.paths.get(category.id) ?? category.name}
                  </Button>
                ))}
            </div>
          ) : state.panel && onCategoryCommand ? (
            <CategoryManagementPanel
              key={
                state.panel.kind === 'edit' ? state.panel.categoryId : 'create'
              }
              mode={state.panel}
              categories={categories.map((category) => ({
                id: category.id,
                name: category.name,
                color: category.color ?? 'blue',
                isDefault: category.isDefault ?? false,
                notesOnly: category.notesOnly ?? false,
                parentId: category.parentId ?? null,
                removed: category.removed,
              }))}
              onCommand={onCategoryCommand}
              onDone={closePanel}
              onSaved={
                state.panel.kind === 'create'
                  ? (): void => {
                      // The next key belongs to the new note, so the menu gives the focus back before it comes.
                      flushSync(() =>
                        setState((current) => ({ ...current, open: false })),
                      )
                      onCreated?.()
                    }
                  : (message): void => {
                      setNotice(message ?? null)
                      closePanel()
                    }
              }
            />
          ) : (
            <CategoryList
              key={state.opening}
              categories={categories}
              currentId={activeCategoryId}
              currentLabel="Current writing category"
              notice={notice && <p role="status">{notice}</p>}
              status={
                isLoading ? (
                  <p
                    role="status"
                    className="p-3 text-sm text-muted-foreground"
                  >
                    Loading categories…
                  </p>
                ) : isError ? (
                  <div role="alert" className="p-3 text-sm">
                    Could not load categories.
                    {onRetry && (
                      <Button variant="ghost" onClick={onRetry}>
                        Retry
                      </Button>
                    )}
                  </div>
                ) : undefined
              }
              onChoose={(id) => {
                onCategoryValueChange(id)
                setState((current) => ({ ...current, open: false }))
              }}
            >
              {(query) => (
                <>
                  {hierarchy.ordered.length === 1 && (
                    <p className="px-3 pb-2.5 type-small text-muted-foreground">
                      Each category has a note of its own, such as one for work
                      and one for home.
                    </p>
                  )}
                  {onCategoryCommand && (
                    <div className="shrink-0 border-t p-1">
                      <CommandItem
                        value="action:create"
                        className="min-h-9 pointer-coarse:min-h-11"
                        onSelect={() =>
                          openPanel({
                            kind: 'create',
                            initialName: query.trim(),
                          })
                        }
                      >
                        <Plus className="size-4" />
                        New category…
                      </CommandItem>
                      <CommandItem
                        value="action:manage"
                        className="min-h-9 pointer-coarse:min-h-11"
                        onSelect={() => openPanel('manage')}
                      >
                        <Settings2 className="size-4" />
                        Manage categories…
                      </CommandItem>
                    </div>
                  )}
                </>
              )}
            </CategoryList>
          )}
        </PopoverContent>
      </Popover>
    </>
  )
}
