import { NextResponse, type NextRequest } from 'next/server';

/**
 * Links cut off mid percent-escape (`/join/%E0%A4%A`, `/play/%E0%A4%A`, e.g. a link truncated when
 * pasted) fail Next's URL decoding before any page runs, which used to show its unbranded
 * "400 Bad Request" (playtests 8 and 11). An invite link goes to an invalid code, so the branded
 * "That invite link is broken" card shows with PLAY and the way back; any other path goes to an
 * unknown one, so the branded "Off the map" page shows. Well-formed paths pass straight through.
 */
export function proxy(request: NextRequest) {
  const path = request.nextUrl.pathname;
  try {
    decodeURIComponent(path);
    return NextResponse.next();
  } catch {
    const url = request.nextUrl.clone();
    url.pathname = path.startsWith('/join/') ? '/join/broken-link' : '/broken-link';
    url.search = '';
    return NextResponse.redirect(url);
  }
}

/** Every page path; build assets and files with an extension never carry a hand-pasted escape. */
export const config = { matcher: '/((?!_next/|.*\\.[A-Za-z0-9]+$).*)' };
