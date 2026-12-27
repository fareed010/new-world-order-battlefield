/** Headers every page must have, and the part of each that matters. Read by the check of next.config.ts and by the live test. */
export const SAFE_HEADERS: readonly (readonly [key: string, part: string])[] = [
  ['content-security-policy', "frame-ancestors 'self'"],
  ['x-frame-options', 'SAMEORIGIN'],
  ['x-content-type-options', 'nosniff'],
  ['referrer-policy', 'strict-origin-when-cross-origin'],
  ['permissions-policy', 'camera=()'],
];
