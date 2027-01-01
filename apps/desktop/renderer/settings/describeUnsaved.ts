/**
 * Says why a form of Settings stays when somebody presses Escape or wants to go on, and which buttons end it.
 *
 * Daily lines and the forms of Categories ask it, so that the same key has the same answer.
 * @param button - The button that saves this form, as it is written there.
 * @returns The sentence below the form.
 * @example describeUnsaved('Create') // => 'This form has a change that is not saved. Press Create or Cancel first.'
 */
export const describeUnsaved = (button: 'Save' | 'Create'): string =>
  `This form has a change that is not saved. Press ${button} or Cancel first.`
