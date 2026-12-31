import type { ReactNode } from 'react'

import { cn } from '@/lib/utils'

/** Answers that belong together, under the subject that a visitor looks for. */
export interface AnswerGroup {
  title: string
  /** Address of the group, for a list of the groups. */
  id?: string
  /** One answer that needs the whole width, such as a long command. */
  isWide?: boolean
  answers: readonly {
    /** Address on the page, for an answer that a link leads to. */
    id?: string
    question: string
    answer: ReactNode
  }[]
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
  // Where the answers are the page itself, they have the color of text to read.
  const answerColor = Heading === 'h2' ? '' : 'text-muted-foreground'
  return (
    <div className="mt-10 border-b">
      {groups.map(({ title, id: groupId, isWide, answers }) => (
        <div
          key={title}
          id={groupId}
          className="group/answers grid scroll-mt-8 gap-x-8 gap-y-6 border-t py-10 lg:grid-cols-[14rem_minmax(0,1fr)]"
        >
          <Heading className="type-h2 leading-tight underline-offset-4 group-target/answers:underline">
            {title}
          </Heading>
          <dl className={cn('-mb-8 gap-x-8', !isWide && 'md:columns-2')}>
            {answers.map(({ id, question, answer }) => (
              <div
                key={question}
                id={id}
                className="scroll-mt-8 break-inside-avoid pb-8 target:[&>dt]:underline target:[&>dt]:underline-offset-4"
              >
                <dt className="type-body font-semibold">{question}</dt>
                <dd
                  className={cn(
                    'type-body mt-1.5 text-pretty leading-6',
                    !isWide && 'max-w-[56ch]',
                    answerColor,
                  )}
                >
                  {answer}
                </dd>
              </div>
            ))}
          </dl>
        </div>
      ))}
    </div>
  )
}
