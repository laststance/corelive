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
      'No. You write and finish lines without one, also without a connection. An account is only for CoreLive Dashboard.',
  },
  {
    question: 'What does CoreLive Dashboard add?',
    answer:
      'Your year in the browser. You open a day, search your finished lines, and see how much you did in each category. It shows the lines of every Mac that you connect.',
  },
  {
    question: 'Where is my writing?',
    answer:
      'On your Mac. When you connect CoreLive Dashboard, your finished lines go to your account with their times, also the earlier ones, and so do the names and colors of your categories. The text of your notes and files stays on the Mac.',
  },
  {
    question: 'Does CoreLive watch what I do?',
    answer:
      'No. The app has no analytics and sends no crash reports. Without an account, it only asks GitHub whether there is a new version.',
  },
  {
    question: 'Does it run on Windows, on a phone, or on an Intel Mac?',
    answer:
      'No. CoreLive needs a Mac with an M1 chip or later and macOS 13 or later.',
  },
  {
    question: 'Can I open my own text files?',
    answer:
      'Yes. ⌘O opens a text file as a note of its own, where ⌘ Enter starts a new line. ⌘S writes the note back. When another app has changed the file, CoreLive asks first.',
  },
  {
    question: 'What if I do the same things every day?',
    answer:
      'Write them once under Daily lines in the settings. CoreLive adds them to your note each day, and leaves out the ones that are still open.',
  },
  {
    question: 'Can I take back a finished line?',
    answer:
      'Yes, at any time. Details lists what you finished on this Mac, with Undo beside it.',
  },
  {
    question: 'What can an AI agent do in CoreLive?',
    answer:
      'An agent on your Mac that has the command of CoreLive can read and change your notes, finished lines, categories, and settings. CoreLive does not ask before each step. Your agent has its own rules for that.',
  },
  {
    question: 'How do I get my writing out?',
    answer:
      'Save a note to a text file with ⌘S. Everything else is in one folder on your Mac that you can copy.',
  },
]
