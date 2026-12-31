import type { ReactNode } from 'react'

/** Answers that belong together, under the subject that a visitor looks for. */
export interface AnswerGroup {
  title: string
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
  return (
    <div className="mt-10 border-b">
      {groups.map(({ title, answers }) => (
        <div
          key={title}
          className="grid gap-x-8 gap-y-6 border-t py-10 lg:grid-cols-[14rem_minmax(0,1fr)]"
        >
          <Heading className="type-h2 leading-tight">{title}</Heading>
          <dl className="-mb-8 gap-x-8 md:columns-2">
            {answers.map(({ id, question, answer }) => (
              <div
                key={question}
                id={id}
                className="scroll-mt-8 break-inside-avoid pb-8"
              >
                <dt className="type-body font-semibold">{question}</dt>
                <dd className="type-body mt-1.5 max-w-[56ch] text-pretty leading-6 text-muted-foreground">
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
