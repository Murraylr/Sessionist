/**
 * Shared error markers.
 *
 * The cross-boundary success/failure contract is the `BgEnvelope` type in
 * types/messages.ts (services return bare values and throw on failure; the
 * background router wraps them). We deliberately keep a single failure model
 * rather than also threading a Result monad through every service.
 */

/** Marker used by every stub in the skeleton. Replace as features land. */
export class NotImplementedError extends Error {
  constructor(feature: string) {
    super(`Not implemented: ${feature}`);
    this.name = 'NotImplementedError';
  }
}

/**
 * An error whose message is safe to show the user verbatim (no secret values).
 * Only these (and NotImplementedError) have their message forwarded to the UI;
 * any other error is reduced to a generic string so a value accidentally
 * interpolated into an Error message can't leak (PRD §14.3 / §15).
 */
export class UserFacingError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'UserFacingError';
  }
}

/** True for errors whose message is known not to contain secret values. */
export function isSafeMessageError(error: unknown): error is Error {
  return error instanceof NotImplementedError || error instanceof UserFacingError;
}
