import type { TestMac } from '../TestMac'

import { isRefusal } from './isRefusal'
import { Violation } from './Violation'

/** Whose version the person takes when CoreLive asks. */
export type Choice = 'the website' | 'this Mac'

/**
 * Answers everything that a Mac asks in "Sync details" and in Details.
 * @param newName - Gives a free name for "Choose another name".
 * @returns The words of the finished lines that were asked about, and whether a refused deletion was given up.
 * @example await answerQuestions(mac, 'the website', () => 'New name 1')
 */
export async function answerQuestions(
  mac: TestMac,
  choice: Choice,
  newName: () => string,
): Promise<{ answeredLines: string[]; isDeletionGivenUp: boolean }> {
  const wanted =
    choice === 'this Mac'
      ? (['use-mac-value', 'choose-another-name', 'try-again'] as const)
      : // A new category has no name on the website that could stay. The Mac asks only for another one.
        (['keep-dashboard-value', 'try-again', 'choose-another-name'] as const)
  let isDeletionGivenUp = false
  for (const { id, type, actions } of (await mac.syncDetails()).rows) {
    const action = wanted.find((each) => actions.includes(each))
    if (!action) continue
    isDeletionGivenUp ||=
      type === 'delete-blocked' && action === 'keep-dashboard-value'
    await mac
      .act({ type: 'syncDetailAction', rowId: id, action, name: newName() })
      .catch((error: unknown) => {
        // An answer before this one can have settled it.
        if (!isRefusal(error)) throw error
      })
  }
  return { answeredLines: await answerLines(mac, choice), isDeletionGivenUp }
}

/** Answers "Compare versions" and the other questions about finished lines. */
async function answerLines(mac: TestMac, choice: Choice): Promise<string[]> {
  const answered: string[] = []
  const { outbox } = await mac.read()
  for (const { state, failure, operation } of Object.values(outbox)) {
    const { completionId } = operation
    const completion = (await mac.read()).completions[completionId]
    if (state !== 'blocked' || !completion) continue
    const { title, remote, revision } = completion
    try {
      if (failure === 'conflict' && remote)
        await mac.act({
          type: 'resolveConflict',
          completionId,
          choice: choice === 'this Mac' ? 'local' : 'server',
          expectedLocalRevision: revision,
          expectedRemoteRevision: remote.revision,
          expectedRemoteCategoryId: remote.categoryId,
        })
      else if (failure === 'dependency')
        await mac.act({ type: 'retrySync', completionId })
      else await mac.move(completionId, 'General')
    } catch (error) {
      if (!isRefusal(error)) throw error
      throw new Violation(
        'a question takes an answer',
        `Details asks about "${title}" (${failure}), and refuses the answer`,
      )
    }
    answered.push(title)
  }
  return answered
}
