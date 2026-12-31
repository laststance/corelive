import { ArrowDown } from 'lucide-react'
import Link from 'next/link'
import type { ReactNode } from 'react'

import { AppPicture } from '../_components/AppPicture'
import { Key } from '../_components/Key'
import { TEXT_LINK_CLASS } from '../_components/textLink'
import yearDark from '../help/_pictures/year-dark.webp'
import yearLight from '../help/_pictures/year-light.webp'

import popupDark from './pictures/chrome-popup-dark.webp'
import popupLight from './pictures/chrome-popup-light.webp'
import editorDark from './pictures/live-editor-dark.webp'
import editorLight from './pictures/live-editor-light.webp'

/** The lines that the moments of the day finish, as the last moment lists them. */
const FINISHED_LINES = [
  { time: '9:05 AM', title: 'Send the invoice', category: 'General' },
  { time: '9:20 AM', title: 'Pay the rent', category: 'General' },
  { time: '9:40 AM', title: 'Fix the lamp', category: 'General' },
  { time: '11:20 AM', title: 'How houseplants drink', category: 'Reading' },
  { time: '2:10 PM', title: 'Repair the broken links', category: 'Work' },
] as const

/** One moment: the time on the left, what happens next to it, and the interface below or beside. */
function Moment({
  time,
  title,
  children,
  picture,
}: {
  time: string
  title: string
  children: ReactNode
  picture: ReactNode
}) {
  return (
    <li className="grid gap-x-8 gap-y-6 border-t py-10 lg:grid-cols-[6rem_minmax(0,1fr)_minmax(0,1.2fr)] lg:py-12">
      <p className="type-data pt-1.5 text-muted-foreground">{time}</p>
      <div>
        <h3 className="type-h2 text-balance leading-tight">{title}</h3>
        <p className="type-body mt-3 max-w-[45ch] text-pretty leading-7 text-muted-foreground">
          {children}
        </p>
      </div>
      <div className="min-w-0 lg:justify-self-end">{picture}</div>
    </li>
  )
}

/** The request to an agent, and the line that came from it. */
function AgentPicture() {
  return (
    <div className="flex w-full flex-col items-start gap-4 lg:w-[480px]">
      <p className="type-body rounded-xl border px-4 py-3 leading-6">
        Repair the broken links on our website, and write it down in CoreLive
        when you are done.
      </p>
      <ArrowDown aria-hidden="true" className="ml-4 size-5 stroke-1" />
      <FinishedRows lines={FINISHED_LINES.slice(-1)} />
    </div>
  )
}

/** Finished lines as a day shows them. */
function FinishedRows({
  lines,
}: {
  lines: readonly (typeof FINISHED_LINES)[number][]
}) {
  return (
    <ul className="w-full border-b lg:w-[480px]">
      {lines.map((line) => (
        <li
          key={line.title}
          className="type-body grid grid-cols-[5.5rem_1fr_auto] items-baseline gap-3 border-t py-3"
        >
          <span className="type-data text-muted-foreground">{line.time}</span>
          <span className="min-w-0">{line.title}</span>
          <span className="type-small text-muted-foreground">
            {line.category}
          </span>
        </li>
      ))}
    </ul>
  )
}

/** Four moments of a made-up day, each with the interface that a person sees then. */
export function OneDay() {
  return (
    <section aria-labelledby="one-day">
      <h2 id="one-day" className="type-h1 text-balance">
        One day with CoreLive
      </h2>
      <p className="type-lead mt-3 max-w-[50ch] text-pretty text-muted-foreground">
        The day is made up. The pictures of windows are the real app.
      </p>
      <ol className="mt-10 border-b">
        <Moment
          time="9:40 AM"
          title="A key brings the note, from any app"
          picture={
            <AppPicture
              light={editorLight}
              dark={editorDark}
              width={480}
              height={340}
              alt="LiveEditor with three finished lines, Send the invoice, Pay the rent and Fix the lamp, and the open line Call Ada about Friday"
            />
          }
        >
          Press <Key sign="⌥">option</Key> <Key>space</Key>, write what you do
          now, and finish it. The same keys put the note away.
        </Moment>
        <Moment
          time="11:20 AM"
          title="A page you read counts too"
          picture={
            <AppPicture
              light={popupLight}
              dark={popupDark}
              width={340}
              height={293}
              alt="The CoreLive popup in Chrome with the title of the page, a category, and the button Add to finished"
            />
          }
        >
          In Chrome, <Key sign="⌥">option</Key> <Key sign="⇧">shift</Key>{' '}
          <Key>K</Key> opens a small window with the page, and Enter adds it to
          your finished lines. You set the extension up once, with a switch in
          CoreLive and a folder that you drop into Chrome.{' '}
          <Link href="/help/chrome" className={TEXT_LINK_CLASS}>
            Set up the extension
          </Link>
        </Moment>
        <Moment
          time="2:10 PM"
          title="Your AI agent writes its part"
          picture={<AgentPicture />}
        >
          An agent on your Mac, such as Claude Code or Codex, can write down
          what it finished for you. Once CoreLive is in your Applications
          folder, you connect it in the settings with one press.{' '}
          <Link href="/help/ai-agents" className={TEXT_LINK_CLASS}>
            Connect another agent
          </Link>
        </Moment>
        <Moment
          time="9:50 PM"
          title="In the evening, the day is there"
          picture={<FinishedRows lines={FINISHED_LINES} />}
        >
          Every finished line has its time and its category. Nothing on this
          list asks you for more.
        </Moment>
        <Moment
          time="Any day"
          title="And the whole year with it"
          picture={
            <AppPicture
              light={yearLight}
              dark={yearDark}
              isFramed={false}
              width={480}
              height={672}
              alt="Your year in CoreLive for Mac: a square for each of the last 365 days, warmer with more finished lines, and below it today with its lines"
            />
          }
        >
          Press Your year. Each square is a day, and a warm one holds many
          finished lines. Click it to read them. It is all on your Mac, without
          an account.{' '}
          <Link href="/help/your-year" className={TEXT_LINK_CLASS}>
            More about your year
          </Link>
        </Moment>
      </ol>
      <p className="type-body mt-6">
        <Link href="/download" className={TEXT_LINK_CLASS}>
          Download CoreLive for Mac
        </Link>
      </p>
    </section>
  )
}
