# CoreLive Roadmap

> **Criterion (物差し):** does it make the daily loop — write a line, press Cmd+Enter, it is kept — **faster, more reliable, or show the keep right where you pressed?**
> If it touches neither the loop nor that reward, it is a deletion candidate, not a polish candidate.
> **Never:** streaks, completion rates, grading, social comparison (DESIGN.md North Star).

**Web role (since #215/#216, 2026-11-03):** sign-in, the read-only Home dashboard, Appearance and category management. Category management stays on the web by decision (#216 U1 and C30). The desktop is account-optional and is the only writing surface; the desktop-only toggles (Today Ember) are not on the web. Requests to the retired editor URLs (`/write`, `/live-editor` and `/braindump`) return 404.

## Direction — decided 2026-12-31 (#253)

**CoreLive keeps one line at a time, and the finished lines are the product.** It is not a task manager like Linear and not a note archive like Obsidian. The writing side stays as small as it is; new work goes into what a finished line gives back.

The owner asked to take the recommended answer and was not there to talk it through, so the check below can change it.

- **Ruled out:** due dates, priorities, states, assignees, boards; links between notes, tags, a graph, a vault, plugins.
- **Taken from the other two, and finished:** categories inside categories, and text files with Markdown highlighting in categories for notes (#246, #247). These notes are a place to think beside the loop, not a second product.

**Check, two weeks after the first desktop release that has #246 and #247.** Save a backup on the release day and one on the check day (`save_workspace_backup`), then compare:

| What the two weeks show                                                 | What it means                                                   |
| ----------------------------------------------------------------------- | --------------------------------------------------------------- |
| Finished lines per day stay or grow                                     | The direction holds                                             |
| Most new writing is in categories for notes, and few lines are finished | CoreLive is used as a note app: look at the Obsidian side again |
| Many lines are open in both backups (the same row id)                   | The missing piece is on the task side                           |

Three questions only the owner can answer belong to the check: Which line was good to see again, and where? What went into another app although CoreLive was open? If one screen could stay besides the editor, which one?

Design record: [docs/design/roadmap-2026-09-no-login-live-editor.md](design/roadmap-2026-09-no-login-live-editor.md) (office-hours 2026-09-02, approved; eng review 2026-09-02, D1–D16 folded; design review 2026-09-04, DR1–DR10 folded, 14 tasks). Superseded by #215: the web LiveEditor it planned was removed.

## Now

- **Removed by #215 (2026-11-03):** the public `/write` route, the web `LiveEditorAPI` host and local store (PR-1), and `completed.importLocal` + `LocalKeepMergeSync` (PR-3). The desktop app is the only writing surface; Home shows each line checked off there.
- **PR-2 — web `TodayEmber` + `useTodayKeeps()` — shipped and removed 2026-09-05.** The web editor's one cell above the editor ("N things kept today" / "Nothing kept yet today") was cut as unnecessary the day it shipped, and the web editor itself is gone since #215. The desktop panel keeps its own Today Ember above the native editor, shown when Settings ▸ LiveEditor ▸ Show Today Ember is on (default off). Keeps land in the desktop app's local workspace and sync to the account.

## Next

- **Look back in LiveEditor itself:** the finished lines of one day, without opening the browser. Details already lists what was finished on this Mac, 20 on a page; a day is what is missing.

## Later

- **Finished things from elsewhere:** a merged pull request becomes a finished line. Chrome (#249) and AI agents (`record_completed_task`) can add them already.
- **skill-tree: kept until the check above.** It only takes tasks from the old web to-do list, so nothing new comes in. If the owner has not used it by then, it goes; if they have, it gets the lines finished in CoreLive for Mac.

## Completed maintenance — 2026-10-05

- Device keeps and notes use independent record keys, preserving sibling-tab additions and edits to different categories. Legacy values remain readable; edits to the same note retain last-write-wins semantics.
- Account-owned deletion receipts let every browser or native editor rescue its own local writing into the selected destination. Visible signed-in editors refresh on focus and every 15 seconds, with durable per-account cursors, retained source backups, retry evidence, and no uploaded draft text. Electron Settings and login windows cannot acknowledge the native editor's note file.

## Cut (unless the criterion changes)

- #53 paste-import + AI auto-labeling.
- #124 side-distinct modifier chords.
- #120 drag a finished task onto Completed. Closed 2026-09-07: the Floating Navigator (retired v0.22.0) and the `todo.*` vertical (deleted v0.21.0) it targeted are both gone.

## How this file is used

- **Ideas** land as GitHub Issues with the `idea` label (file them with `/spec`). **Decided** work moves into Now / Next / Later here. **Designs** live in `docs/design/`.
- Vocabulary for sorting an Issue: **Loop** (the write → Cmd+Enter pipe), **Reward** (seeing the keep, immediate first, yearly heatmap long-horizon), **Trace** (the Completed journal as memory).
- Reorder only by the criterion above; the North Star line never moves.
