import { Button } from '@corelive/live-editor/ui/button'
import { useRef, useState } from 'react'

import {
  CategoryManagementPanel,
  type CategoryPanelMode,
} from '../editor/CategoryManagementPanel'
import { ColorDot } from '../editor/ColorDot'

import { useSettings } from './SettingsProvider'

/**
 * Category management inside Settings, working fully offline (D4, DA8).
 *
 * Lists the device workspace's live categories, with children indented under their parent, and
 * reuses the editor's {@link CategoryManagementPanel} so create / rename / recolor / move / delete
 * share one form and one set of inline refusal messages. Every change is a step-4b worker command
 * sent through {@link SettingsProvider}; sync to the dashboard happens later, quietly.
 * Rendered by {@link ElectronSettingsPage} in the Categories section.
 *
 * @example <OfflineCategoryManagement />
 */
export function OfflineCategoryManagement() {
  const { snapshot, sendCategoryCommand } = useSettings()
  const [mode, setMode] = useState<CategoryPanelMode | null>(null)
  /** What became of a deleted category. */
  const [message, setMessage] = useState<string | null>(null)
  const list = useRef<HTMLUListElement>(null)
  if (snapshot.phase !== 'ready')
    return (
      <p className="type-small leading-5 text-muted-foreground" role="status">
        Categories are available once LiveEditor has opened.
      </p>
    )
  const live = snapshot.categories.filter(
    (category) => !category.removed && !category.historical,
  )
  const roots = live.filter((category) => category.parentId === null)
  const rows = roots.flatMap((root) => [
    { category: root, depth: 0 },
    ...live
      .filter((child) => child.parentId === root.id)
      .map((child) => ({ category: child, depth: 1 })),
  ])
  // One key per edited category (and one for create) remounts the form, so switching rows never keeps a stale draft.
  const panelKey = mode?.kind === 'edit' ? mode.categoryId : 'create'
  const close = (result?: string): void => {
    setMode(null)
    setMessage(result ?? null)
    // The form goes away with its button, and the button that opened it can be new.
    requestAnimationFrame(() => list.current?.focus())
  }
  const form = mode && (
    <div
      onKeyDown={(event) => {
        if (event.key !== 'Escape' || event.nativeEvent.isComposing) return
        // It cancels the form, as in the menu of LiveEditor. Only the next one puts the window away.
        event.preventDefault()
        event.stopPropagation()
        close()
      }}
    >
      <CategoryManagementPanel
        key={panelKey}
        mode={mode}
        categories={live}
        onCommand={sendCategoryCommand}
        onDone={() => close()}
        onSaved={close}
      />
    </div>
  )
  return (
    <div className="space-y-3">
      {message && (
        <p role="status" className="type-small leading-5">
          {message}
        </p>
      )}
      <ul
        ref={list}
        tabIndex={-1}
        aria-label="Categories"
        className="divide-y rounded outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        {rows.map(({ category, depth }) => (
          <li
            key={category.id}
            className="py-1"
            style={{ paddingInlineStart: depth * 16 }}
          >
            <div className="flex items-center justify-between gap-3">
              <span className="flex min-w-0 items-center gap-2">
                <ColorDot color={category.color} />
                <span className="truncate" title={category.name}>
                  {category.name}
                </span>
                <span className="sr-only">{category.color}</span>
              </span>
              <Button
                variant="ghost"
                size="sm"
                aria-label={`Edit ${category.name}`}
                onClick={() =>
                  setMode({ kind: 'edit', categoryId: category.id })
                }
              >
                Edit
              </Button>
            </div>
            {/* The form stands at the category it changes, also in a long list. */}
            {mode?.kind === 'edit' && mode.categoryId === category.id && (
              <div className="-mx-3 pt-2 pb-3">{form}</div>
            )}
          </li>
        ))}
      </ul>
      {mode?.kind === 'create' ? (
        // The form has the space of a menu around it. Here it starts where the list does.
        <div className="-mx-3">{form}</div>
      ) : (
        <Button
          variant="outline"
          onClick={() => setMode({ kind: 'create', initialName: '' })}
        >
          New category
        </Button>
      )}
    </div>
  )
}
