import { z } from 'zod'

/** The word that a person types to delete the account. Anything else deletes nothing. */
export const DELETE_ACCOUNT_CONFIRMATION = 'delete'

export const DeleteAccountInputSchema = z.object({
  confirmation: z.literal(DELETE_ACCOUNT_CONFIRMATION),
})

export const DeleteAccountOutputSchema = z.object({
  /** False when all data is deleted, but Clerk still has the sign-in. */
  isSignInDeleted: z.boolean(),
})
