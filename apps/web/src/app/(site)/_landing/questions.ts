/** One question of a visitor. The answers use facts from the README and the code only. */
interface Question {
  question: string
  answer: string
}

/** Shown on the start page, and given to search engines as FAQPage data. */
export const QUESTIONS: readonly Question[] = [
  {
    question: 'What does it cost?',
    answer: 'Nothing. CoreLive for Mac and CoreLive Dashboard are free.',
  },
  {
    question: 'Do I need an account?',
    answer:
      'No. You write and finish lines without one, also without a connection. An account is only for CoreLive Dashboard, where you see your finished lines in the browser.',
  },
  {
    question: 'Where is my writing?',
    answer:
      'On your Mac. When you connect CoreLive Dashboard, the text, time, and category of each finished line go to your account. Notes and files stay on the Mac.',
  },
  {
    question: 'Does it run on Windows, on a phone, or on an Intel Mac?',
    answer:
      'No. CoreLive needs a Mac with an M1 chip or later and macOS 13 or later. CoreLive Dashboard opens in any browser.',
  },
  {
    question: 'Can I open my own text files?',
    answer:
      'Yes. Open a text file with ⌘O, and save the note to it with ⌘S. When another app has changed the file, CoreLive asks before it writes.',
  },
  {
    question: 'What if I want to write without finishing anything?',
    answer:
      'Mark a category “For notes”. There, ⌘ Enter starts a new line, and Markdown is highlighted.',
  },
  {
    question: 'Can I take back a finished line?',
    answer:
      'Yes, at any time. Details lists what you finished on this Mac, with Undo beside it.',
  },
  {
    question: 'What can an AI agent read?',
    answer:
      'Only an agent that you connect yourself, on the same Mac. It can then read your notes and your finished lines, and write new ones.',
  },
]
