import { z } from 'zod'

/** The word that a person types to delete the account. Anything else deletes nothing. */
export const DELETE_ACCOUNT_CONFIRMATION = 'delete'

export const DeleteAccountInputSchema = z.object({
  confirmation: z.literal(DELETE_ACCOUNT_CONFIRMATION),
  /** Clerk ID of the account that the person saw when they confirmed. */
  expectedAccountId: z.string().min(1),
})

export const DeleteAccountOutputSchema = z.object({
  /** False when all data is deleted, but Clerk still has the sign-in. */
  isSignInDeleted: z.boolean(),
})

/** Goes with UNAUTHORIZED, so that a browser can tell a deleted account from a sign-in that ran out. */
export const AccountDeletedDataSchema = z.object({
  isAccountDeleted: z.literal(true),
})
