import { treaty } from '@elysiajs/eden';
import type { Api } from '../../../api/src/app';

export type StitchGridApp = Api['app'];

let cached: ReturnType<typeof treaty<StitchGridApp>> | null = null;

/**
 * End-to-end typed Elysia Eden client. Shares the same-origin session cookie with
 * the existing fetch wrapper, so new endpoints get compile-time route/body/response types.
 */
export function getEdenClient() {
  if (!cached) {
    const origin = typeof window !== 'undefined' ? window.location.origin : 'http://localhost:3001';
    cached = treaty<StitchGridApp>(origin, {
      parseDate: true,
      fetch: { credentials: 'same-origin' },
      headers: { 'x-requested-with': 'StitchGrid' },
    });
  }
  return cached;
}
