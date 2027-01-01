---
name: CoreLive
description: A small text editor for Mac where the finished line stays.
colors:
  paper: 'oklch(1 0 0)'
  ink: 'oklch(0.145 0 0)'
  action: 'oklch(0.205 0 0)'
  action-text: 'oklch(0.985 0 0)'
  quiet-fill: 'oklch(0.97 0 0)'
  quiet-text: 'oklch(0.556 0 0)'
  line: 'oklch(0.922 0 0)'
  focus: 'oklch(0.708 0 0)'
  danger: 'oklch(0.577 0.245 27.325)'
  day-0: 'oklch(0.96 0.008 80)'
  day-1: 'oklch(0.89 0.06 75)'
  day-2: 'oklch(0.78 0.11 70)'
  day-3: 'oklch(0.65 0.14 60)'
  day-4: 'oklch(0.55 0.16 40)'
  paper-dark: 'oklch(0.145 0 0)'
  card-dark: 'oklch(0.205 0 0)'
  ink-dark: 'oklch(0.985 0 0)'
  action-dark: 'oklch(0.922 0 0)'
  quiet-fill-dark: 'oklch(0.269 0 0)'
  quiet-text-dark: 'oklch(0.708 0 0)'
  line-dark: 'oklch(1 0 0 / 10%)'
  focus-dark: 'oklch(0.556 0 0)'
  danger-dark: 'oklch(0.704 0.191 22.216)'
  day-0-dark: 'oklch(0.22 0.012 40)'
  day-1-dark: 'oklch(0.32 0.06 50)'
  day-2-dark: 'oklch(0.45 0.1 55)'
  day-3-dark: 'oklch(0.58 0.13 60)'
  day-4-dark: 'oklch(0.7 0.15 65)'
typography:
  hero:
    fontFamily: 'ui-sans-serif, system-ui, sans-serif'
    fontSize: 'clamp(44px, calc(24px + 6.25vw), 96px)'
    fontWeight: 600
    lineHeight: 1.02
    letterSpacing: '-0.03em'
  h1:
    fontFamily: 'ui-sans-serif, system-ui, sans-serif'
    fontSize: '36px'
    fontWeight: 600
    lineHeight: 1.15
    letterSpacing: '-0.02em'
  h2:
    fontFamily: 'ui-sans-serif, system-ui, sans-serif'
    fontSize: '24px'
    fontWeight: 500
  h3:
    fontFamily: 'ui-sans-serif, system-ui, sans-serif'
    fontSize: '18px'
    fontWeight: 600
  lead:
    fontFamily: 'ui-sans-serif, system-ui, sans-serif'
    fontSize: '18px'
    fontWeight: 400
    lineHeight: 1.55
  body:
    fontFamily: 'ui-sans-serif, system-ui, sans-serif'
    fontSize: '15px'
    fontWeight: 400
  note:
    fontFamily: 'ui-sans-serif, system-ui, sans-serif'
    fontSize: '16px'
    fontWeight: 400
    lineHeight: 1.5
  small:
    fontFamily: 'ui-sans-serif, system-ui, sans-serif'
    fontSize: '13px'
    fontWeight: 400
  caption:
    fontFamily: 'ui-sans-serif, system-ui, sans-serif'
    fontSize: '12px'
    fontWeight: 500
    letterSpacing: '0.05em'
  data:
    fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace'
    fontSize: '13px'
    fontWeight: 500
    fontFeature: 'tnum'
rounded:
  sm: '6px'
  md: '8px'
  lg: '10px'
  xl: '14px'
  full: '9999px'
spacing:
  '1': '4px'
  '2': '8px'
  '3': '12px'
  '4': '16px'
  '6': '24px'
  '8': '32px'
components:
  button-primary:
    backgroundColor: '{colors.action}'
    textColor: '{colors.action-text}'
    rounded: '{rounded.md}'
    padding: '8px 16px'
    height: '36px'
  button-main-action:
    backgroundColor: '{colors.action}'
    textColor: '{colors.action-text}'
    rounded: '{rounded.md}'
    height: '52px'
  button-outline:
    backgroundColor: '{colors.paper}'
    textColor: '{colors.ink}'
    rounded: '{rounded.md}'
    padding: '8px 16px'
    height: '36px'
  button-outline-hover:
    backgroundColor: '{colors.quiet-fill}'
  button-ghost-hover:
    backgroundColor: '{colors.quiet-fill}'
  button-destructive:
    backgroundColor: '{colors.danger}'
    textColor: '#ffffff'
    rounded: '{rounded.md}'
    height: '36px'
  card:
    backgroundColor: '{colors.paper}'
    textColor: '{colors.ink}'
    rounded: '{rounded.xl}'
    padding: '24px'
  toggle-on:
    backgroundColor: '{colors.quiet-fill}'
    textColor: '{colors.action}'
    rounded: '{rounded.md}'
    height: '36px'
  note-field:
    textColor: '{colors.ink}'
    typography: '{typography.note}'
    padding: '16px 24px'
  heatmap-cell:
    backgroundColor: '{colors.day-0}'
    size: '12px to 32px'
---

# Design System: CoreLive

## Overview

**Creative North Star: "The finished line stays."**

Everything around the writing is neutral, and the days you filled have color. The interface is the stock shadcn Default theme with the fonts of the system. It has no brand color. The heatmap is the only place with warm color, because each cell is a day that you filled.

The app is a window beside other work. It is small, it opens on the text, and it asks for nothing. The web pages use the same parts at the same sizes, so the Mac app and the browser look like one product.

**Key Characteristics:**

- Neutral surfaces with zero chroma, in light and in dark
- System fonts, with no web font to load
- Warm color in the heatmap only
- Thin borders and very light shadows
- 36px controls, and 44px on touch screens
- On a public page, one thing leads: the title, and what it is for

## Colors

The palette is black, white, and the grays between them, plus one warm ramp for days. `packages/live-editor/src/themes/registry.ts` is the source. `pnpm theme:generate` writes the CSS, and `pnpm theme:check` fails when the two differ.

### Primary

- **Action** (`--primary`): the filled button and the selected control. It is near black in light and near white in dark. A view has one filled button.

### Neutral

- **Paper** (`--background`, `--card`): the page and the cards. In dark, a card is lighter than the page.
- **Ink** (`--foreground`): text. Its contrast on paper is 19.8:1 in light and 19.0:1 in dark.
- **Quiet text** (`--muted-foreground`): times, categories, and explanations. Its contrast on paper is 4.7:1 in light and 7.6:1 in dark.
- **Quiet fill** (`--muted`, `--secondary`, `--accent`): hover, selected rows, and secondary buttons.
- **Line** (`--border`, `--input`): 1px borders and dividers.
- **Focus** (`--ring`): the focus ring. `base.css` mixes 25% ink into it, so that the ring has at least 3:1 on every theme.
- **Danger** (`--destructive`): deleting, and errors. Nothing else is red.

### The days

- **Day 0 to Day 4** (`--hm-0` to `--hm-4`): the five levels of the heatmap. The number of finished lines decides the level.

| Finished lines on the day | Level | Name          |
| ------------------------- | ----- | ------------- |
| 0                         | 0     | rest day      |
| 1                         | 1     | quiet day     |
| 2 to 3                    | 2     | good day      |
| 4 to 6                    | 3     | full day      |
| 7 or more                 | 4     | very full day |

### Named Rules

**The Heatmap Cathedral Rule.** The level depends on the count of finished lines and on nothing else. The same line finished twice counts twice. A cell is 12px to 32px wide, and at least 16px on a touch screen. A finger that hits the day beside the one it means goes there with one press in the open day, so the cell is the one control below 44px. On every theme the two hottest levels have a hue between 20 and 70, and `generate-theme-css.test.ts` fails otherwise.

**The Days Only Rule.** Warm color never decorates. A button, a badge, or a background uses the neutral tokens and never `--hm-*`. `no-hardcoded-amber.test.ts` fails when an orange value stands outside the heatmap or outside a theme that is meant to have it.

### Theme system

There are 14 themes in 7 families, each with a light and a dark mode: Default, Warm Cathedral, Harbor, Grove, Rose Tea, Iris, and Graphite. Default is what a new person sees. `System` follows the device between the two modes of the chosen family; it is kept as `system` for Default and as `harbor-system` for another one. The other families are a choice in Settings and never appear without it. Warm Cathedral is written by hand in `base.css`, with text at 17.5:1 in light (its "App-wide warm-up"), and a snapshot test locks it. Read colors from tokens only, because every screen has to work in all 14 themes.

## Typography

**Display, Body, and Label Font:** the sans-serif font of the system
**Data Font:** the monospaced font of the system

There is one family for everything people read, and a second one for numbers that line up. Size and weight make the hierarchy. `packages/live-editor/src/styles/typography.css` holds the nine tiers as `type-*` classes.

### Hierarchy

- **Hero** (600, 44px to 96px): the title of the start page, of the download page and of the help, and the last line of the first two. It grows with the window.
- **H1** (600, 36px): the title of an article and of every other public page, and a section of the start page and of the download page.
- **H2** (500, 24px): a section of every other page, and a group inside a section of the start and download pages.
- **H3** (600, 18px): the title of a card.
- **Lead** (400, 18px): the sentence below a hero or an H1. Below a hero it has 20px from `sm`.
- **Body** (400, 15px): text that people read. Keep a line under 75 characters.
- **Small** (400, 13px): times and explanations.
- **Caption** (500, 12px, uppercase, 0.05em): badges, and the ends of a scale.
- **Data** (500, 13px, monospaced, tabular numbers): counts, sizes, and versions.

### Named Rules

**The Writer's Font Rule.** The note field starts with the sans-serif font at 16px and a line height of 1.5. The font, the size, and the text color are a choice in Settings, and no other rule changes them.

## Layout

Spacing comes from a 4px scale. The common steps are 8, 12, 16, and 24px. A card has 24px of padding. In LiveEditor, every text starts 24px from the edge: the name of the category, the note, the lists, and the line below.

The Dashboard has a sidebar and one column that is at most 1180px wide, with 16px on each side and 24px from `sm`. Titles, text, and lines share one left edge. The layout changes at 640px (`sm`), 768px (`md`), and 1024px (`lg`).

The Dashboard answers three questions: what I finished today, what my year looks like, and where a line from before is. What a person finished is one record at the left: Today, and the Journal with the days before. Activity stands beside it, 364px wide, and stays while they read on. Under 896px of room, Activity stands between Today and the Journal. The words of a person come before every chart, because they say more than a number. No line stands on the page twice, and a new account sees its first steps and its empty year, nothing else.

Activity shows one thing at a time: the year, the last 30 days, or the last 7. The browser keeps the choice. When the Journal shows one category, Activity counts only its lines. Today goes on with every category, and says so beside its heading.

LiveEditor opens at 480 by 640px, and its screens have to work at 320px too. Settings opens at 740 by 680px with its sections at the left, beside LiveEditor when there is room. Under 520px, a menu at the top takes their place, with the search below it.

### Named Rules

**The One Page Rule.** The sections of a page stand on the page with 32px and a 1px line between them. They have no box. A card is for something that stands alone: a dialog, an error, or a choice such as a palette.

**The Still Page Rule.** While data loads, its section keeps the height that it will have. Nothing below it moves. What is said about the connection takes the place of a sentence that stands there already. A search says what it found at the number of the Journal ("34 finished lines found"). Activity counts the whole year, and its heading says nothing about a search: more words there wrap, and push the year down.

**The Control height Rule.** A control is 36px high. The small one is 32px, and the large one is 40px. On a touch screen every control is at least 44px high. Two controls of the public pages are larger, because they lead: the download is 52px high, and the search at the top of the help is 64px high from `lg`.

**The First Glance Rule.** A public page shows one thing first, before anybody reads. Title, sentence and action stand together at the left, in this order, and nothing stands beside the title but a window of CoreLive. What the Mac needs, the version and the size are small and quiet, and always there before the download.

## Elevation & Depth

Surfaces are flat. A 1px border separates a card from the page, and dark mode adds a lighter card color. Shadows are small, and only things that float have a visible one.

### Shadow Vocabulary

- **Control** (`0 1px 2px 0 rgb(0 0 0 / 0.05)`): filled and outlined buttons, switches, and outlined toggles.
- **Card** (`0 1px 3px 0 rgb(0 0 0 / 0.1), 0 1px 2px -1px rgb(0 0 0 / 0.1)`): cards.
- **Floating** (`0 10px 15px -3px rgb(0 0 0 / 0.1), 0 4px 6px -4px rgb(0 0 0 / 0.1)`): dialogs. A menu uses the smaller `shadow-md`.
- **Window** (`0 25px 50px -12px rgb(0 0 0 / 0.25)`): a window of CoreLive on a public page, as a picture or to try (`WINDOW_CLASS`). On dark paper a shadow does not show, so the border takes 20% of the ink there.

## Shapes

Corners are gently rounded: 6px for small parts, 8px for buttons and inputs, 10px for the frame of a segmented control, and 14px for cards. A full circle is for switches, avatars, and slider handles. Borders are 1px in the line color. A colored border on one side of a box is not part of this system.

## Components

### Buttons

Plain and quiet. One filled button per view, and everything else is outlined or a ghost.

- **Shape:** gently rounded (8px), 36px high, with 16px of padding on each side.
- **Primary:** the action color with the control shadow. Hover makes the fill 90% opaque.
- **Outline and ghost:** the quiet fill appears on hover.
- **Focus:** a 2px ring at full strength.
- **Disabled:** 50% opacity, and the pointer has no effect.

### Cards

- **Shape:** 14px corners, a 1px border, and the card shadow.
- **Inside:** 24px of padding and 24px between the parts. A card never stands inside another card.

### Inputs

- **Style:** 36px high, a 1px border, and 8px corners.
- **Error:** the danger color on the border and on the ring, with the reason in text below the field.

### Dialogs

- **Behavior:** the page behind turns 50% black. The dialog fades in and grows from 95%. Escape closes it, and the focus returns to where it was.

### The note field

This is the center of the app, and it is the window: no border and no box. The caret is the focus sign, so the field has no ring when it has the focus. The spelling marks of the browser are off. A finished line stays in place with a 1px strike that covers only the words and ends at the last letter. A check mark covers its `- [x]`, and the text itself keeps it. The mark keeps its width, because in a text field each row starts at the same edge: without the width, the place before the mark and the place before the words would look the same, and letters would go to the wrong one. The mark is a picture. A click on it puts the caret before the first word, and the save line answers: when the line was finished, with **Undo**.

One row of controls stands above the note. The category is at the left. **Details**, **Your year**, **Window options** (⋯) and the button that closes the window are at the right. What a person sets once stands behind ⋯ or in Settings, never in the row. The free part of the row moves the window. With **Compact Header** the row uses the small control of 32px and is 37px high in place of 49px.

One line of text, the save line, stands at the lower edge of the window, 40px high and in the same place at all times. It speaks about the line with the caret, for as long as the caret is there. In an open line it offers **Finish the line** with its key. In a finished line it says when that was, such as "Finished 17:05", with **Undo**, also days later. Nothing there leaves by a clock. Only the answer to a key goes away by itself, such as "Write a line first." Without such a line it says what is saved, and how to get the window back while somebody is new. A failed save comes before all of it, with **Retry** and **Copy writing**. It says "Saved" when the writing rests, and not between two words.

The first finished line leads on in one sentence: "Finished. It is in Your year, under today." Your year is a link in it. Below it stands the key that brings the window back, because somebody may close it next.

Until a line is finished, the sentence in the empty note is in ink and says what belongs there and why, and the whole row above it stands in the quiet color. Afterwards it is the other way round, and the sentence only names the key. An answer to what somebody just did stands in ink, and the state of saving in the quiet color. Under 400px the state loses the words that the button beside it says too.

A finished line is closed. Someone who goes on typing at its end gets a new line, and so does text that comes without a key, such as dictated words or a paste. **Finish again** after Undo gives a line its old time, because a line belongs to its day. Somebody can still change the words of a finished line in the note. Its record keeps the words that were finished.

Command+Z right after a finish opens the line again, and Shift+Command+Z finishes it again. Whoever has typed since then means the typing, which belongs to the browser as in every text field. These keys do nothing in Details.

### Details

**Back to note** stands where the note has its category, because the lists have the lines of all categories. What needs a decision comes first, then recovery copies, then the finished lines as one list under the headings of their days. The next lines come by themselves. A line that CoreLive Dashboard does not have yet says so in its own row. **Undo** beside a line opens it, and the row stays where it is until the view closes: it says "Open again in General", and its button finishes the line again. So no other row comes under the pointer, and the second half of a double-click does nothing. **Change category** is a menu on the row that starts on the category of the line. The search stands above the list at all times, and the name of a category finds its lines too. The result of every other action names the line, and stands in the place of the line below the note. The heading "Finished lines" is only read aloud when no other list stands above it, so the newest line stands high. Times are written as the Mac writes them. A button in a dialog has the name of what it does.

### The keyboard

It belongs to the note, or to the view over it, and one place in the code decides about it (`noteKeyboard.ts`). When a menu, a dialog or a view closes, or Settings opens from ⋯, the focus goes back to the note at the same caret, at the moment of closing and not after the fade. A press of the pointer on a button leaves the focus in the note. While a word is not confirmed, such as a Japanese one, the press ends it first. A letter that is typed while a button has the focus goes into the note behind what is selected there, and only Space and Return press the button, which somebody reached with the Tab key. From the choice of another note until it is open, the note before takes no letter and no finish. Escape leaves a view from every place in the window.

### Settings

The window stays until somebody closes it, so that the help, a page or a file that it opens never takes away the setting that it explains. It is a window of the Mac: its red button, Command+W and Escape put it away. While CoreLive is in front it stands above LiveEditor, because there the effect of a setting is seen, and the sign-in page stands above both. Another app that comes to the front covers it like any window. Only LiveEditor has a setting to hide then. Escape first cancels a form or a search that is open. Its labels cannot be selected, and its scroll bar is thin. It has eight sections, named after what a person looks for: General, Appearance, LiveEditor, Shortcuts & sound, Daily lines, Categories, Connections and Account. The open one has a gray fill and bold text, also under the pointer. Help is a link at the foot of the list. A section begins with one plain sentence for somebody who does not know what its name means, and the sentence ends with **Read more**, which opens the article about it.

A search stands above the sections, and Command+F reaches it. Each setting has the everyday words for it in `settingsIndex.ts`, and a setting without an entry there does not compile. A result is the setting and not its section: a press goes to its control and marks its row for two seconds.

A long section has groups with a heading and at most 5 controls. Names have a capital letter at the start only. A row has the name and one sentence at the left and the control at the right (`SettingRow`). Wide controls share one column of 240px, so Appearance reads like one form and fits into the window without scrolling. A slider has its value in words at its right (`SliderRow`). Palettes stand in a list, because a grid of seven has a hole. A setting that was changed has its own **Reset** beside its name, and there is no button that resets several at once. A control that has no effect is off, and its sentence says what turns it on. A failed change says so in its own row. Every change is saved at once, except Daily lines, which writes into the note, and the form of a category. Both wait for **Save** or **Cancel**, and the list of sections says "Not saved" until then. Escape closes only a form without a change.

What a press did stands at the lower edge of the window with the next step: "“Home” is there." with **Open it**, and "“Home” was deleted." with where everything goes and **Undo**. The workspace deletes a category only when this message goes away: with the next change, another section, or the window. So Undo has nothing to put together again, and no other Mac has heard of it. A category that is made here leaves LiveEditor at its note.

### The note on the start page

A visitor can use it without an account. It is a window of CoreLive, as wide as the page, and everything that a finished line changes stands in it: the note, today beside it, and the year below both. In the app the year is a view of its own. Here it is in the same window, so that a visitor sees with one look where the line goes.

The top row has the names of LiveEditor. It is a picture, and nothing in it can be pressed, so all but the category stand in the quiet color. The note has the text field and the strike of the app, at 24px and with a 2px strike. Below it stands the save line, with what to do and what a reload takes away at the left, and **Finish the line** at the right. **Undo** and **Redo** appear at its left, so the button stays at the edge. The Tab key reaches **Finish the line** first. Under `md` the button stands above the words.

The list, the 32px square, and the last square of the year follow the text of the note. The square changes its color in 400ms, and a pressed button stays under the finger: from the sixth line on, the list scrolls by itself, and it never scrolls the page. Under `lg` a longer list moves the year down. The headline above the window is never struck, because a struck headline reads as deleted text.

### The blocks of the help

Below the search stand eight blocks (`Card`, 14px corners), one for each part of the page: its name in H3, and how much is in it in the quiet color. They stand four in a row from `lg`, and two in a row under it. A block is a link to its part. Nobody has to read a list of links before they know what the help holds.

### The name and its stage

Where the name is a mark, `StageLabel` stands beside it on the same line: "CoreLive Alpha". The word has the small style, the normal weight and the quiet color, no box, and is never larger than the name. The Dashboard has the name at the end of its sidebar. On a phone the links of the header stand closer, and the icon goes before a word does. In running text the name stays "CoreLive".

A version that a person reads has the word behind it, "0.37.0 Alpha" (`withStage`), and ESLint refuses one without it. Files, addresses and programs get the bare version.

### Keys

A page that explains a key shows it as `Key`: a 28px high box with a 1px border and 6px corners, with the sign and the word that is printed on the key (`⌘ command`, `⌥ option`, `⇧ shift`, `return`, `space`). A bare sign stands only in running text next to a word, as in "⌘ Enter". In the app and in the note on the start page, the menu of a button and the line below the note show the sign bare at the right, as the menus of macOS do. On a touch screen a button shows no keys.

### Answers on public pages

`AnswerGroups` shows questions in named groups: the name of the group on the left (H2), and its questions in two columns on the right. Every answer is open, so a search on the page finds each word. The start page and the download page use the same part.

### Long articles of the help

An article with four parts or more has a list of them, and so has a shorter one with steps inside a part, unless a picture stands beside its steps. From 1280px the list stays beside the text, 236px wide, and marks the part that a person reads. On a narrower screen it stands before the parts, as underlined links. Once it has scrolled away, a bar at the top names the part and opens the same list.

In the list of all pages, each topic opens and closes, and only the topic of the open page is open at first.

The first text that names a place in Settings has a quiet line below it that says how Settings opens (`settingsHint.ts` adds it). **Open it in full size** is only below a picture that is drawn smaller than it is.

### Error pages

A wrong address and a failed page stand in the frame of the website (`SiteMessage`), so the start page, Help and the sign-in are where they always are. A failed page of the Dashboard stands beside the sidebar. `global-error.tsx` draws the name and the message in the same measures by hand, because the styles and the router may be what failed.

The message says what happened, what is safe, and what to press. There is one filled button: **Try again**, and after a second failure the way out. When the whole site failed, **Try again** stays the filled one, because the other pages failed too. What a try has found out stands in the line below the buttons, with its time, and so does what happens by itself. The sentence above keeps its height. So nothing moves. An address that is a name we know, such as `/signup` or `/Download`, opens its page at once (`app/known-address`). One prepared page answers every other wrong address. Its sentence, **Start page** and **Search the help** come from the server and work without scripts. The scripts put the address and the page that was probably meant into places that are kept free for them, so nothing that can be pressed moves. The search field takes the words of the address when the help has something with all of them. A pressed button turns at its left edge until the page is there. Without a connection, the notice at the lower edge names the link that waits, with **Cancel**, on every page. On the Dashboard that is also a category, which stays on the same page: until it opens, the page stays where it is, because it still shows the lines from before.

Without a connection every error page waits, and opens by itself when the website answers (`useRecovery`). Once somebody has gone on to another page, nothing opens behind their back. A pressed link of Next.js and a result of the help search wait too, and `OfflineNotice` says at the lower edge of the window which one. Only one thing opens: while a link waits, the failed page promises nothing for itself. After **Cancel** it asks the website again, and opens by itself. When a part of a page did not arrive, the page asks the website at once, and blames no connection that works. A plain link, such as one to a place in another article, still ends on the error page of the browser.

### Steps, pictures and troubles in the help

A number on a picture is the number of the step that names this control, and every control that a step names and the picture shows has its number. A step that asks for another window has a small picture of its own below its text. Windows of CoreLive, CoreLive Dashboard and Chrome are real. Windows of Finder, Safari and macOS are drawn (`drawings.ts`), because a real one would show somebody's Mac, and the line below says "A drawing."

After the steps stands one line with a check mark, **It worked when:**, and below it one line for each thing that can go wrong. It starts in bold with what a person sees, as a question, and goes on with what helps. There is no "If not".

On a page that lists names, the filter stands above the picture, and the picture goes away while somebody filters. Rows that few people look for are folded below the title of their part. A word of the filter and a link to such a row open them.

A link to another website has an arrow and opens a new tab, so that the steps stay open.

### Text to take along

A command or a folder stands in `CodeLine`: monospace on `muted/40`, 1px border, 8px corners, with a Copy button that answers in place. It breaks after a space or a slash, and never inside a word.

### Agents in Settings

**Settings ▸ Connections** has one line for each AI agent: its name, its state in words below the name, and one outlined button at the right, in the same row as every other setting. No agent has a logo or a filled button. The next step and a failure stand in the row itself, and stay until the state changes. A command there stands in `CodeLine` too.

### The small window in Chrome

One filled button, and the message below it in one sentence. A quiet line above the button says from the start where the page goes, and that connected AI agents can read it, because a person has to know that before they press. The button names this line for a screen reader. **Help** stands last, underlined and in ink, and only while something keeps the page from being added. It is not there while nobody knows whether the page was added, because its new tab closes the window, and the next one would add the page again.

The pictures in the Chrome Web Store show the real windows at twice their size on the quiet fill, each with one sentence. The two promo pictures have the icon of the app, one finished line, and days of a year on dark paper.

### The heatmap

One cell is one day, and the grid shows 365 days in weeks that start on Monday. A cell is a button that opens its day. The arrow keys move by day and by week. Beside one category, the day begins with the lines of that category, as its square counted them. It says how many lines the day has in all, and one button shows them. From Today, a day is whole from the start. The fullest day of each month has a thin ring. The legend gives the numbers of each level.

Where 53 weeks have no room beside each other, they stand in bands below each other: three beside the Journal and on a phone, two on a tablet. **Your year** in LiveEditor does the same. No day is ever outside the screen.

**Your year** in LiveEditor draws the same heatmap in a small window. The weeks wrap into bands, so the whole year is there at 320px without sideways scrolling. The legend says how many lines each color stands for, and the lines of the open day stand below the grid. The view shows this Mac only, and says so when an account is connected.

### EXP+

The page shows the categories with their finished lines. A category is one row: a circle, its name, what today added, and the number of its lines. Its subcategories hang on a branch from its circle, and it counts their lines too, like in the sidebar. The groups fill the width in columns, one on a phone and three on a wide screen, so no category is ever outside the screen.

The circle has the color of the heatmap, because it counts the same lines: 0, 1–19, 20–99, 100–299, and 300 or more. The key below the circles says so. The steps have no names, and nothing happens when a category reaches one.

"+2 today" stands in ink beside the total, because it is the news of the page, and the circle gets the ink ring that today has in the heatmap. It is never "+0": a category without a line from today says nothing. In a column of less than 20rem it stands below the total, so that the name keeps its room. The line above the circles gives the sum of the day, in H3, and opens the day with these lines, as on the Dashboard. On a day without a line it says "No finished line from today yet.", which is also true when a Mac has not sent its lines. One message stands there at a time, and when today cannot load, it says so, because a missing number would look like a day without work.

The page shows each name and total already, so the list of the sidebar is folded behind **Categories** here. One press opens it, and it stays open on this page. On every other page it is always open.

A press on a category opens its lines beside it, under their days, with the check mark that a finished line has everywhere. A window under 1024px of width or 540px of height has no room beside a row, so they open in a dialog there, like a day. **Edit category** opens the form of this category from "Manage categories", alone in its window, so a category has one editor.

### Categories

"Manage categories" is one list. A press on a category opens everything about it in its place, in words: name, color, **Inside**, **Add subcategory**, **Delete**. One form is open at a time, and only Save and Cancel close one with a change in it.

Every change says what it did, with **Undo** beside it: in the window, and at the end of the sidebar, outside of what scrolls. EXP+ has it at the lower edge of the page instead, near the circles that change, with Undo right behind its text. After an Undo, the change before it stands there with its own. **Delete** asks where the lines go, and its Undo brings the category back with its lines, its place and its subcategories. A failure stands beside its control, once, and says what is safe. Without a connection nothing waits: the change is refused at once.

### Charts

Bars are neutral, so that only the days have warm color. The dot of a category keeps the color that a person chose for it.

### The sign-in and the sign-up

One column of at most 400px, and from 1024px a drawing of an evening beside it. Every step has the same parts from top to bottom: what to do (H2), one sentence, the form, and one folded line of help for this very step. Nothing else stands on the page.

The address and the password stand on one screen. A rule stands below its field from the start and gets a check mark when it is kept. What only the service can check, such as a stolen password or a name that is free, never gets one. The reason for a refusal takes its place. What becomes of a press stands at the button that was pressed, whichever it was: why it did not work, that it takes long, and the check for a person. After **Stop waiting** the text names that button, and the keyboard is on it. Where a field or a filled button follows, one line is free for it from the start, so a message of one line moves neither. Nothing is said to be sent before the service has answered. What the service has taken is never asked for again: when only the last answer is lost, a step without a field says what is done, such as "Your new password is saved", and offers the sign-in. A button is never off because of a mistake: a press says what is missing. Every code has the same step, whatever it is for.

The forms are ours (`components/auth/`), on the calls that Clerk documents. Only a step that they do not know shows Clerk's own form (`ClerkSteps.tsx`).

### The sign-in window of the Mac app

300 by 400px. The strip at the top has the name in its middle, like the title bar of macOS. It moves the window and never scrolls away. The window says what it is for, and that CoreLive works without an account. What comes after the sign-in is said after it. **Not now** and Escape close it. Its help takes the whole window, with **Back** at the top. While it waits for the browser, a ribbon in the color of the theme pulses, and with reduced motion it stands still. All its cells have one tone, so that it does not look like a progress bar.

### News about the app

What CoreLive has to say about itself stands in one line between the note and the save line, in the quiet color, with one outlined button. It is there only when there is news, and it holds one message at a time. Because the save line keeps its place, no button slides under a pointer that is on its way to **Finish the line**. The Tab key reaches the save line first.

When several things want to be said, this is the order:

1. Writing that is not saved. The save line says it, with **Retry** and **Copy writing**. Until it is saved, the line of an update is empty. It keeps its height, so nothing moves.
2. The save line: the result of what somebody just did, then the line with the caret, then saving and sync. A result of Details or Your year stands in its place, and the news goes away until the save line is back.
3. The Applications folder, because CoreLive cannot update from any other place.
4. An update.

Nothing in this line ever takes the focus by itself, and CoreLive never opens a dialog by itself: a dialog that comes while somebody writes takes their letters.

### The move to Applications

A CoreLive that runs from the DMG or from Downloads says so in one quiet sentence above the save line, with an outlined **Move to Applications** beside it. It comes after the first finished line and never before it. It takes no focus and covers no text, and the button keeps the focus while the app moves. After the move, one sentence says that CoreLive arrived, and it goes away after 30 seconds. In Settings the same sentence and button stand in place of the settings that need the Applications folder.

### An update

"CoreLive 0.38.0 Alpha is available" has **Download**, and "CoreLive 0.38.0 Alpha is ready" has **Restart**, each with a × beside it. Settings ▸ General has the same sentences and buttons, and the menus name the version and lead there. The line takes its place when nobody has typed, dictated, scrolled or moved the pointer for 5 seconds, and gives it back after 1 second of rest, so the note never changes its height under somebody who writes. The caret stays in sight. × puts a sentence away until the next start; the next sentence is new news. A press with the pointer leaves the caret in the note. The first stop of the Tab key is the line and not a button, and a letter that is typed there goes to the note. **Download** never turns into **Restart** under the focus or under a press. Where macOS needs a password to change the app, it asks after the press on **Restart** and never before. "Show save and sync status" does not hide the line, because an update is neither.

### The window of the DMG

One white picture for light and dark, because Finder writes the names of the icons in black on a picture in both. It holds one sentence and one arrow in ink, and nothing else. `dmg-picture.mjs` draws it at 1x and 2x.

## Do's and Don'ts

### Do:

- **Do** read every color from a token.
- **Do** ship a default that needs no setting, and then offer the setting (Presets First, Then Options).
- **Do** use one date style on a screen, from `formatCalendarDay.ts` (Dates).
- **Do** show the whole reason next to the control that failed.
- **Do** keep every action reachable with the keyboard.

### Don't:

- **Don't** load a web font.
- **Don't** use warm color outside the heatmap.
- **Don't** put a card inside a card.
- **Don't** show a streak, a percentage of finished tasks, a grade, or a comparison with other people.
- **Don't** use confetti, bouncing motion, or animation that follows the scroll position.
- **Don't** end the heatmap on a cool color.

## Motion

Motion shows what changed and then stops. Today Ember, an optional cell above the note, fills in 400ms when a line is finished. A theme change fades in 200ms. Dialogs and menus fade in or out. With reduced motion, every change is instant, and nothing on the page may wait for the end of a transition.

## Voice

CoreLive speaks like a quiet companion. It uses short, plain sentences and says what happened.

- A line that is done is a **finished line**, on every screen. The app never calls it a task, a keep, a win, or an entry.
- The heatmap says "2 finished lines, good day". A day without one is a "rest day". Beside one category it gives only the number ("no finished line in Work"), because the day can have been full with other lines.
- The first screen says "Write one thing. ⌘ return finishes it." In the app, a key has the name that is printed on it.
- An error says what happened, what is safe, and what to press. It promises only what someone has checked.
- The year in review gives sums ("Year-in-Review"). It never says what is missing.
- Never write "productivity", "crush", "10x", or "you missed a day".
