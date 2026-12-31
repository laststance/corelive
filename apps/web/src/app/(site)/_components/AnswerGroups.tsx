import type { ReactNode } from 'react'

import { cn } from '@/lib/utils'

/** Answers that belong together, under the subject that a visitor looks for. */
export interface AnswerGroup {
  title: string
  /** Address of the group, for a list of the groups. */
  id?: string
  /** One answer that needs the whole width, such as a long command. */
  isWide?: boolean
  /** An answer that only a Mac can use. A phone leaves it out. */
  isForMacOnly?: boolean
  answers: readonly {
    /** Address on the page. Without one, the words of the question make it. */
    id?: string
    question: string
    answer: ReactNode
  }[]
}

/** Makes the address of a question from its words.
 * @example toAddress('What stays on the Mac?') // => 'what-stays-on-the-mac'
 */
function toAddress(question: string): string {
  return question
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
}

/**
 * Questions with open answers, in groups. The start page and the download page show theirs with it.
 *
 * All answers stay open, so a search on the page finds every word.
 * @param heading - Level of the group titles: `h2` on a page that has nothing but answers.
 * @example <AnswerGroups groups={QUESTION_GROUPS} />
 */
export function AnswerGroups({
  groups,
  heading: Heading = 'h3',
}: {
  groups: readonly AnswerGroup[]
  heading?: 'h2' | 'h3'
}) {
  // Each question is a heading too, so a screen reader can go from one to the next.
  const Question = Heading === 'h2' ? 'h3' : 'h4'
  return (
    <div className="mt-10 border-b">
      {groups.map(({ title, id: groupId, isWide, isForMacOnly, answers }) => (
        <div
          key={title}
          id={groupId}
          className={cn(
            'group/answers grid scroll-mt-8 gap-x-8 gap-y-6 border-t py-10 lg:grid-cols-[14rem_minmax(0,1fr)]',
            isForMacOnly && 'pointer-coarse:hidden',
          )}
        >
          <Heading className="type-h2 leading-tight underline-offset-4 group-target/answers:underline">
            {title}
          </Heading>
          <div className={cn('-mb-8 gap-x-8', !isWide && 'md:columns-2')}>
            {answers.map(({ id, question, answer }) => (
              <div
                key={question}
                id={id ?? toAddress(question)}
                className="scroll-mt-8 break-inside-avoid pb-8 target:[&>:first-child]:underline target:[&>:first-child]:underline-offset-4"
              >
                <Question className="type-body font-semibold">
                  {question}
                </Question>
                <div
                  className={cn(
                    'type-body mt-1.5 text-pretty leading-6',
                    !isWide && 'max-w-[56ch]',
                  )}
                >
                  {answer}
                </div>
              </div>
            ))}
          </div>
        </div>
      ))}
    </div>
  )
}
