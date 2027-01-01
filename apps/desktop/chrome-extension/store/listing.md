# The listing in the Chrome Web Store

Every text and picture that the dashboard of the store asks for, in its order. A person copies them by hand, because the API takes only the package. Change them here first, so that a pull request shows the difference. `store-listing.test.ts` compares them with the extension, the help and the privacy page.

The rules: [store listing](https://developer.chrome.com/docs/webstore/cws-dashboard-listing), [pictures](https://developer.chrome.com/docs/webstore/images), [privacy](https://developer.chrome.com/docs/webstore/cws-dashboard-privacy), [distribution](https://developer.chrome.com/docs/webstore/cws-dashboard-distribution).

## Package

`pnpm build:extension` writes `apps/desktop/dist/chrome-store/corelive-chrome-<version>.zip`. The name and the summary of the listing come from its `manifest.json`.

## Store listing

### Description

```text
This button adds the page you just read to your finished lines, and it needs CoreLive for Mac.

CoreLive is the done notepad for Mac: press ⌘ Enter, and the line stays in your note and in your year, without an account. What you read counts too.

HOW IT WORKS
1. On a page you read, press the CoreLive button, or ⌥⇧K.
2. A small window shows the title and the address of the page. Change the title or the category, if you like.
3. Press “Add to finished”. The page is a finished line of today, with its time and its category.

WHAT YOU NEED
• A Mac with Apple silicon and macOS 13 or later
• CoreLive for Mac in your Applications folder: https://www.corelive.app/download
• The switch “Chrome extension”, in CoreLive under Settings ▸ Connections

WHAT IT TAKES
Nothing, until you open it with its button or with ⌥⇧K. Then it shows you the title and the address of the page, and Add to finished makes a finished line of both. It reads nothing else on the page, and it does not know which other pages you visit. Look at the address first, because some hold a private link. It leaves out a name and a password in front of the address, what stands behind #, and codes such as utm_source. When the address is still longer than 200 characters, it also leaves out what stands behind “?”, or the whole address. Like every finished line, it goes to your account when you connect one. Chrome itself keeps only the category that you chose last.

People and AI read your lines only when you ask for it, for security, or when the law requires it. CoreLive does not sell your data, and does not use it for any other purpose or to judge your credit. CoreLive gives your lines only to Vercel and Neon, the companies that run the website and the database, and to an AI agent that you connect.

What CoreLive does with the data that the extension takes follows the Limited Use requirements of the Chrome Web Store. An AI agent that you connect can read these lines too, and may send them to the company that runs its model. That company’s rules apply there.

Everything that CoreLive keeps: https://www.corelive.app/privacy
Help: https://www.corelive.app/help/chrome

CoreLive is in alpha: it changes often, and a new version can work differently. The lines in the pictures are made up. The windows are the real app.
```

### Category

```text
Workflow & Planning
```

### Language

```text
English
```

### Store icon

`icons/icon-128x128.png` of the package, 128 x 128.

### Screenshots

In this order, 1280 x 800. `pnpm store:pictures` makes them and the two promo pictures.

1. `1-add-the-page.png`
2. `2-finished-lines.png`
3. `3-your-year.png`
4. `4-what-it-takes.png`

### Small promo tile

`promo-small.png`, 440 x 280.

### Marquee promo tile

`promo-marquee.png`, 1400 x 560.

### Homepage URL

```text
https://www.corelive.app/help/chrome
```

### Support URL

```text
https://www.corelive.app/help/chrome-does-not-add
```

### Mature content

```text
No
```

## Privacy

### Single purpose description

```text
Adds the page that is open in the current tab to the finished lines of CoreLive for Mac, when the user presses a button.
```

### activeTab justification

```text
When the user presses the button of the extension or its keyboard shortcut, the extension reads the title and the address of the open page and shows them, so that the user can add them as a finished line. It reads no other tab, and it runs no code in the page.
```

### nativeMessaging justification

```text
The app CoreLive for Mac keeps the finished lines. The extension asks this app for the names of the categories, and sends it the title and the address when the user presses “Add to finished”. The extension talks to nothing else, and sends nothing to a server itself. When the user has connected an account, the app sends the line there, like every finished line. An AI agent that the user connects to the app can read the line too, and may send it to the company that runs its model.
```

### storage justification

```text
Keeps the category that the user chose last, so that it is chosen the next time. Nothing else is stored.
```

### Are you using remote code?

```text
No, I am not using remote code
```

### Data usage

Check this kind of data, and no other. Its words in the dashboard are "The list of web pages a user has visited, as well as associated data such as page title and time of visit".

```text
Web history
```

The owner of the publisher checks all three below "I certify that the following disclosures are true", because only they can know that. Read the words of the dashboard first: these come from a picture in its documentation.

```text
I do not sell user data to third parties
I do not use or transfer user data for purposes that are unrelated to my item's single purpose
I do not use or transfer user data to determine creditworthiness or for lending purposes
```

### Privacy policy URL

The page says when people and AI read lines, in the words of the description above. Its answer about the extension says that the use of the data follows the [Limited Use requirements](https://developer.chrome.com/docs/webstore/program-policies/limited-use), which the store asks for.

```text
https://www.corelive.app/privacy
```

## Distribution

### Payments

```text
Free
```

### Visibility

```text
Public
```

### Distribution

```text
All regions
```

## Test instructions

No username and no password.

### Additional instructions

```text
1. On a Mac with Apple silicon, get CoreLive from https://www.corelive.app/download and drag it to Applications. It needs no account.
2. Open it. In the menu bar, choose CoreLive > Settings, then Connections. Turn on “Chrome extension”.
3. In Chrome, open any web page and press the CoreLive button in the toolbar.
4. Press “Add to finished”. The window says “Added to General.”
5. In CoreLive, press ⌘D. The page is the first line.
```
