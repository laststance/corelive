/** One question of a visitor. The answers use facts from the README and the code only. */
interface Question {
  question: string
  answer: string
}

/** Shown on the start page, and given to search engines as FAQPage data. */
export const QUESTION_GROUPS: readonly {
  title: string
  answers: readonly Question[]
}[] = [
  {
    title: 'Price and account',
    answers: [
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
          'Your year in the browser, with the lines of every Mac that you connect. There you also see how much you did in each category.',
      },
      {
        question: 'Who makes CoreLive?',
        answer:
          'Laststance.io. The source code is public on GitHub, and Apple has checked the app for harmful software.',
      },
      {
        question: 'Does it run on Windows or on a phone?',
        answer: 'No. CoreLive is an app for the Mac.',
      },
    ],
  },
  {
    title: 'Your writing',
    answers: [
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
        question: 'How do I get my writing out?',
        answer:
          'Save a note to a text file with ⌘S. It is plain text, and a finished line has - [x] in front of it. Everything else on your Mac is in one folder that you can copy: ~/Library/Application Support/CoreLive.',
      },
    ],
  },
  {
    title: 'What it can do',
    answers: [
      {
        question: 'Can I open my own text files?',
        answer:
          'Yes, with ⌘O, to read and to write. You cannot finish a line in a file: ⌘ Enter only starts a new line there, so your file gets no marks from CoreLive. ⌘S writes the note back, and CoreLive asks first when another app has changed the file.',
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
          'An agent that you connect can read and change your notes, finished lines, categories, and settings. CoreLive does not ask before each step. Your agent has its own rules for that.',
      },
    ],
  },
]
