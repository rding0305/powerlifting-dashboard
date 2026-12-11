/** Shared bits of the Today screen (kept apart from components for fast refresh). */
import { ApiError } from '../../app/api';

/** What a failed plan save says. */
export const saveError = (e: unknown) =>
  e instanceof ApiError && e.status === 409
    ? 'The plan changed on another phone and has been reloaded. Try again.'
    : e instanceof ApiError
      ? e.message
      : 'Saving failed. Try again.';
