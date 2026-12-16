import { NextResponse, type NextRequest } from 'next/server';

/**
 * Invite links cut off mid percent-escape (`/join/%E0%A4%A`, e.g. a link truncated when pasted) fail
 * Next's URL decoding before any page runs, which used to show its unbranded "400 Bad Request"
 * (playtest 8). Send them to an invalid code instead, so the branded "That invite link is broken"
 * card shows with PLAY and the way back. Well-formed paths pass straight through.
 */
export function proxy(request: NextRequest) {
  const path = request.nextUrl.pathname;
  try {
    decodeURIComponent(path);
    return NextResponse.next();
  } catch {
    const url = request.nextUrl.clone();
    url.pathname = '/join/broken-link';
    url.search = '';
    return NextResponse.redirect(url);
  }
}

export const config = { matcher: '/join/:path*' };
