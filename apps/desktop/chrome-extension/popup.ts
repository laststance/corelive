import { finishedTask, keptTitleLength, pageAddress } from './finishedTask'

/** The name under which CoreLive's switch registers its helper with Chrome. */
const HOST = 'com.corelive.app'
/** What the list of categories says when there is none to choose. */
const NOT_AVAILABLE = 'Not available'
/** How long the confirmation stays before the popup closes itself. */
const CLOSE_AFTER_MS = 1200

/** Requests and answers of CoreLive's helper; `electron/mcp/chromeHost.ts` is the other side. */
type Request =
  | { type: 'categories' }
  | { type: 'add'; requestId: string; categoryId: string; title: string }
type Answer =
  | { ok: true; categories: Category[] }
  | { ok: true; path: string }
  | { ok: false; reason: string }
interface Category {
  id: string
  path: string
  isDefault: boolean
}

/** The parts of Chrome the popup uses. */
export interface PopupChrome {
  tabs: {
    query: (filter: {
      active: true
      currentWindow: true
    }) => Promise<{ title?: string; url?: string }[]>
  }
  runtime: {
    sendNativeMessage: (host: string, message: Request) => Promise<Answer>
  }
  storage: {
    local: {
      get: (key: string) => Promise<Record<string, unknown>>
      set: (items: Record<string, unknown>) => Promise<void>
    }
  }
}

const OPEN_CORELIVE = 'Open CoreLive and try again.'
/** Only the switch in CoreLive registers the helper, and it takes the helper away again. */
const TURN_ON =
  'Turn on “Chrome extension” in the settings of CoreLive for Mac.'
/** The helper of an older app names only the extensions that it knew. */
const UPDATE = 'Update CoreLive for Mac, then try again.'
/** What the popup says when it gets no categories; for any other reason it is {@link OPEN_CORELIVE}. */
const LIST_MESSAGES: Record<string, string> = {
  'helper-missing': TURN_ON,
  'helper-too-old': UPDATE,
  // CoreLive is open here: it answered.
  refused: 'CoreLive could not list your categories. Try again.',
}
/** What the popup says when the page was not added. */
const MESSAGES: Record<string, string> = {
  'helper-missing': TURN_ON,
  'helper-too-old': UPDATE,
  'app-unavailable': OPEN_CORELIVE,
  'category-unavailable': 'This category is gone. Choose another one.',
  'result-unknown':
    'CoreLive did not answer. Press again; the page is added only once.',
}

/**
 * Finds out why Chrome gave no answer of the helper.
 *
 * Three errors come before the helper starts. After any other one it may have added the page.
 * https://developer.chrome.com/docs/extensions/develop/concepts/native-messaging
 * @param error - What `sendNativeMessage` threw.
 * @returns A key of {@link MESSAGES}.
 * @example reasonOf(new Error('Specified native messaging host not found.')) // => 'helper-missing'
 */
function reasonOf(error: unknown): string {
  if (/not found/i.test(String(error))) return 'helper-missing'
  if (/forbidden/i.test(String(error))) return 'helper-too-old'
  // CoreLive writes the place of its helper again when it opens.
  if (/failed to start/i.test(String(error))) return 'app-unavailable'
  return 'result-unknown'
}

/**
 * Runs the popup: shows the page, loads the categories, and adds the page when asked.
 *
 * `main.ts` calls it once each time the reader opens the popup. The popup makes one id for its
 * page, so pressing the button again after an error never adds the page twice.
 * @param chrome - Chrome's extension API; tests pass a fake.
 * @param close - Closes the popup after the confirmation.
 * @example await startPopup(chrome, () => window.close())
 */
export async function startPopup(
  chrome: PopupChrome,
  close: () => void,
): Promise<void> {
  const form = document.querySelector<HTMLFormElement>('#add')!
  const title = document.querySelector<HTMLTextAreaElement>('#title')!
  const category = document.querySelector<HTMLSelectElement>('#category')!
  const button = document.querySelector<HTMLButtonElement>('#submit')!
  const message = document.querySelector<HTMLElement>('#message')!
  const limit = document.querySelector<HTMLElement>('#limit')!
  const help = document.querySelector<HTMLAnchorElement>('#help')!
  const requestId = crypto.randomUUID()
  /** The page may have been added, so only the same page may be sent until CoreLive tells. */
  let isInDoubt = false

  const say = (text: string, kind: 'status' | 'error'): void => {
    message.textContent = text
    message.dataset.kind = kind
    message.setAttribute('role', kind === 'error' ? 'alert' : 'status')
    // A link closes the popup, and with it goes the id that keeps the page from being added twice.
    help.hidden = kind !== 'error' || isInDoubt
  }
  const ask = async (request: Request): Promise<Answer> =>
    chrome.runtime.sendNativeMessage(HOST, request).catch((error: unknown) => ({
      ok: false as const,
      reason: reasonOf(error),
    }))

  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true })
  const address = pageAddress(tab?.url)
  if (address === null) {
    form.querySelectorAll('textarea, select, button').forEach((control) => {
      control.setAttribute('disabled', '')
    })
    category.options[0]!.textContent = NOT_AVAILABLE
    say('Open a web page first.', 'error')
    return
  }
  title.value = tab?.title ?? ''
  document.querySelector('#address')!.textContent = address

  let isReady = false
  const update = (): void => {
    const kept = keptTitleLength(title.value, address)
    const hint =
      kept === null
        ? ''
        : `Too long. CoreLive keeps the first ${kept} characters.`
    // Writing the same text again would make a screen reader say it for every letter.
    if (limit.textContent !== hint) limit.textContent = hint
    button.disabled = !isReady || finishedTask(title.value, address) === ''
  }
  const loadCategories = async (): Promise<boolean> => {
    const answer = await ask({ type: 'categories' })
    if (!answer.ok || !('categories' in answer)) {
      category.options[0]!.textContent = NOT_AVAILABLE
      const reason = answer.ok ? 'refused' : answer.reason
      say(LIST_MESSAGES[reason] ?? OPEN_CORELIVE, 'error')
      return false
    }
    // Without the last category the default one is chosen.
    const { lastCategoryId } = await chrome.storage.local
      .get('lastCategoryId')
      .catch((): Record<string, unknown> => ({}))
    category.replaceChildren(
      ...answer.categories.map(({ id, path }) => {
        const option = document.createElement('option')
        option.value = id
        option.textContent = path
        return option
      }),
    )
    const chosen =
      answer.categories.find(({ id }) => id === lastCategoryId) ??
      answer.categories.find(({ isDefault }) => isDefault)
    if (chosen) category.value = chosen.id
    category.disabled = false
    return true
  }

  title.addEventListener('input', update)
  form.addEventListener('submit', (event) => {
    event.preventDefault()
    void add()
  })
  title.addEventListener('keydown', (event) => {
    // A finished task is one line, so Enter adds it. An open input method keeps its Enter.
    if (event.key !== 'Enter' || event.isComposing) return
    event.preventDefault()
    if (!button.disabled) void add()
  })

  /** Stops changes to what was sent, while nobody knows whether it was added. */
  const lock = (isLocked: boolean): void => {
    title.readOnly = isLocked
    category.disabled = isLocked
  }

  /** Sends the page once; the button stays off until the answer is there. */
  async function add(): Promise<void> {
    isReady = false
    update()
    lock(true)
    say('Adding…', 'status')
    const categoryId = category.value
    const answer = await ask({
      type: 'add',
      requestId,
      categoryId,
      title: finishedTask(title.value, address!),
    })
    if (answer.ok && 'path' in answer) {
      // The page is added, also when Chrome cannot remember the category.
      await chrome.storage.local
        .set({ lastCategoryId: categoryId })
        .catch(() => undefined)
      say(`Added to ${answer.path}.`, 'status')
      setTimeout(close, CLOSE_AFTER_MS)
      return
    }
    const reason = answer.ok ? 'refused' : answer.reason
    // Only an answer about this page ends the doubt; one that never reached the app does not.
    if (reason === 'result-unknown') isInDoubt = true
    else if (reason === 'category-unavailable') isInDoubt = false
    lock(isInDoubt)
    // The list shows the categories of now, or the message for a missing connection stays.
    if (reason === 'category-unavailable' && !(await loadCategories())) return
    say(MESSAGES[reason] ?? 'CoreLive could not add this page.', 'error')
    isReady = true
    update()
    button.focus()
  }

  isReady = await loadCategories()
  update()
  if (isReady) button.focus()
}
