import { finishedTask, pageAddress } from './finishedTask'

/** The name under which CoreLive's switch registers its helper with Chrome. */
const HOST = 'com.corelive.app'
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

const TURN_ON =
  'Turn on “Chrome extension” in CoreLive → Settings → Application.'
const MESSAGES: Record<string, string> = {
  'app-unavailable': TURN_ON,
  'category-unavailable': 'This category is gone. Choose another one.',
  'result-unknown':
    'CoreLive did not answer. Press again; the page is added only once.',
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
  const requestId = crypto.randomUUID()

  const say = (text: string, kind: 'status' | 'error'): void => {
    message.textContent = text
    message.dataset.kind = kind
    message.setAttribute('role', kind === 'error' ? 'alert' : 'status')
  }
  const ask = async (request: Request): Promise<Answer> =>
    chrome.runtime.sendNativeMessage(HOST, request).catch(() => ({
      // Chrome rejects when no helper is registered, or when it ended without an answer.
      ok: false as const,
      reason: 'app-unavailable',
    }))

  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true })
  const address = pageAddress(tab?.url)
  if (address === null) {
    form.querySelectorAll('textarea, select, button').forEach((control) => {
      control.setAttribute('disabled', '')
    })
    say('Open a web page first.', 'error')
    return
  }
  title.value = tab?.title ?? ''
  document.querySelector('#address')!.textContent = address

  let isReady = false
  const update = (): void => {
    button.disabled = !isReady || finishedTask(title.value, address) === ''
  }
  const loadCategories = async (): Promise<boolean> => {
    const answer = await ask({ type: 'categories' })
    if (!answer.ok || !('categories' in answer)) {
      category.options[0]!.textContent = 'Not available'
      say(TURN_ON, 'error')
      return false
    }
    const { lastCategoryId } = await chrome.storage.local.get('lastCategoryId')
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

  /** Sends the page once; the button stays off until the answer is there. */
  async function add(): Promise<void> {
    isReady = false
    update()
    say('Adding…', 'status')
    const answer = await ask({
      type: 'add',
      requestId,
      categoryId: category.value,
      title: finishedTask(title.value, address!),
    })
    if (answer.ok && 'path' in answer) {
      await chrome.storage.local.set({ lastCategoryId: category.value })
      say(`Added to ${answer.path}.`, 'status')
      setTimeout(close, CLOSE_AFTER_MS)
      return
    }
    const reason = answer.ok ? 'refused' : answer.reason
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
