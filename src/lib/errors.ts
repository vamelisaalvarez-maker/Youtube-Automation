/** Safe to show to the user as is. */
export class UserError extends Error {}
/** The job must not be retried: trying again can't help. */
export class PermanentError extends UserError {}
export class NotConfiguredError extends PermanentError {}

export const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e)).slice(0, 1000);
