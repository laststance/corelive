# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Stage

CoreLive is an alpha. It changes often, and a change can break something that worked before. Breaking changes are welcome, and an older Mac app may stop syncing until it is updated. What a person wrote is never lost.

People read "Alpha" beside the name and behind each version. `packages/desktop-contract/src/release-stage.ts` holds the word. The version itself stays `X.Y.Z`, because a suffix would cut installed apps off from updates.

## Users

CoreLive is for one person on a Mac who finishes many small things in a day and forgets most of them by the evening. That person writes lines while working, finishes them one at a time, and wants to see later that the day was not empty.

CoreLive has no teams, no shared spaces, and no managers.

The first readers of the public pages are people who tried a to-do list or an issue tracker and stopped. This is inferred from the owner's goal and not yet checked with real people.

## Product Purpose

CoreLive is a small text editor for Mac. You write a line and press Command+Enter. The line is finished, and it is kept with its day. CoreLive Dashboard shows a year of finished lines as a heatmap.

The owner's words for the feeling it should give: 「些細でも経験値、今日自分頑張ったなと自分を肯定できる感覚」. In English: even something small counts, and I can say that I did well today.

## Goal

The owner set this goal on 2026-12-31. CoreLive becomes the app that people choose in a field between Todoist and Jira that has no name yet. It has to hold up next to Notion, Linear, Asana, the dashboards of New Relic, and Obsidian. No public screen is an exception.

| Goal                                                                                    | Value on 2026-12-31                             | Reached when                                                                                    |
| --------------------------------------------------------------------------------------- | ----------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| The field has a name, and one sentence says what only CoreLive does                     | No name                                         | The landing page, the help, and the README use the same sentence                                |
| New screens are based on research                                                       | 0 screens collected                             | 50 or more screens from Mobbin, and each decision names its screen or says why there is none    |
| The first line is finished soon after a visitor opens corelive.app                      | Not possible, because the page has no download  | No account, no explanation, 5 clicks or fewer, and 60 seconds or less without the download time |
| Every public screen is well designed                                                    | 21 of 40 for the signed-in web app (2026-12-30) | `/impeccable critique` gives 36 of 40 or more to every screen                                   |
| The help is complete                                                                    | 0 help pages                                    | A script in CI finds 0 missing settings, menu items, and agent tools                            |
| CoreLive wins a blind comparison with the same kind of screen from the five products    | Not measured                                    | Models from 3 vendors choose it 8 times out of 10, with the order swapped                       |
| Jev, a model that answers typed questions, is checked for sorting tasks into categories | Refused, because it needs paid credits          | Jev has sorted the same 50 tasks as the 3 models in issue #252                                  |

A comparison by models does not replace the judgment of people. This table does not prove how many people use CoreLive.

On 2027-01-01 the owner closed the two goals about scores: "Every public screen is well designed" and "CoreLive wins a blind comparison". Models score and compare CoreLive no more.

- The last critique scores of the screens were 27 to 37 of 40, so the target of 36 for every screen was not reached.
- Models from 3 vendors chose CoreLive often enough on all 7 kinds of screens, with the names hidden.
- The owner compared the same pictures by eye and chose CoreLive in 19 of 19 pairs of app screens and in 4 of 14 pairs of website pages. Models had chosen it in every pair of website pages, so they did not see what a person sees there.
- The reason for closing them: the five products serve other purposes, so "which one is better" has no answer, and polishing from here is not a mechanical process.

Tests, E2E runs and checks of the real app go on.

## Positioning

The field is called **done notepad**. A done notepad is a place to write freely, where ⌘ Enter finishes a line and the finished line stays with its day.

The sentence for the website, the help, and the README is:

> CoreLive is the done notepad for Mac: press ⌘ Enter, and the line stays in your note and in your year, without an account.

The research of 2026-12-31 compared 5 large products and the nearest small ones. Obsidian with a free plugin can do all of it after setup. Tasks.txt has the same key, but it moves finished tasks away the next day. No product was found that does the following without setup and without an account: free text, one key, the line stays, a dated record, and a view of the year.

CoreLive for Mac shows the year itself, in **Your year** of LiveEditor, without an account and without a connection.

Nobody has checked the name for trademarks.

## Operating Context

- LiveEditor is a window beside other work. A keyboard shortcut opens it. It can stay on top of other windows, or leave when you switch to another app.
- Writing needs no account and no connection. An account is only for CoreLive Dashboard, which runs in the browser.
- LiveEditor opens and saves text files on the Mac.
- An AI agent on the same Mac can read and write notes and tasks through MCP. A Chrome extension adds the page you are reading.

## Capabilities and Constraints

- CoreLive for Mac runs on Apple silicon with macOS 13 or later. There is no version for Windows, Linux, iPhone, or Android.
- Categories have two levels.
- The names in use are LiveEditor, CoreLive Dashboard, category, note, completion, Details, Settings, Daily lines, and For notes.
- CoreLive never gets due dates, priorities, assignees, boards, streaks, or completion rates.
- A change never adds a step or time between writing a line and keeping it.
- A change never loses writing or a file.

## Brand Commitments

- The voice is a quiet companion. It never pushes and never grades.
- `DESIGN.md` holds the look.

## Evidence on Hand

- The app, its settings, its menus, and its agent tools are in this repository.
- Signed and notarized releases are on GitHub. All releases together had 236 DMG downloads on 2026-12-31.
- There are no testimonials, no customer names, no press, and no user count. Never write any.

## Product Principles

1. The first line comes before any account, any choice, and any explanation.
2. Show the app working instead of saying that it works.
3. Writing is never deleted without a way back.
4. An empty day is a rest day. CoreLive never says that you missed something.
5. Say only what someone has checked.

## Accessibility & Inclusion

The target is WCAG 2.2 AA. Every action works from the keyboard. Motion stops when the Mac asks for reduced motion. Touch targets are at least 44 px on touch screens.
