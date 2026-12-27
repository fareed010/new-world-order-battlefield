/**
 * Google Analytics, only with the site owner's ID (NEXT_PUBLIC_GA_ID) and only after the player's yes: before that nothing is
 * loaded and no cookie is set. What is sent is which kind of screen was open, never a room code, a call sign or the address itself.
 */
import { localStore } from './localStore';

const ID = process.env.NEXT_PUBLIC_GA_ID ?? '';
export const GA_ID: string | null = /^G-[A-Z0-9]+$/.test(ID) ? ID : null;

/** null: not answered yet. Kept on this device. */
export const usageStats = localStore<boolean | null>('rts.usageStats', () => null, (raw) => (typeof raw === 'boolean' ? raw : null));

const SCREENS: readonly string[] = ['lobby', 'join', 'settings', 'matches', 'profile', 'skirmish', 'play'];
/** The kind of screen an address shows. Room and invitation codes stay out: whoever has one can join. */
export function screenOf(pathname: string): string {
  const [first = '', second = ''] = pathname.split('/').filter(Boolean);
  if (!first) return '/';
  if (!SCREENS.includes(first)) return '/other';
  if (first !== 'play' || !second) return `/${first}`;
  return `/play/${/^(skirmish|crisis|campaign)-/.exec(second)?.[1] ?? 'online'}`;
}

/** Another site's name, without the page; nothing for our own pages, whose addresses may hold a code. */
export function referrerOf(referrer: string, origin: string): string {
  try {
    const from = new URL(referrer).origin;
    return from === origin || from === 'null' ? '' : from;
  } catch {
    return '';
  }
}

type Gtag = (...args: unknown[]) => void;
type AnalyticsWindow = Window & { dataLayer?: unknown[]; gtag?: Gtag } & Record<`ga-disable-${string}`, boolean | undefined>;

/**
 * Google's script counts the first screen by itself as soon as it reads `js`, with whatever was `set` before it, else with the
 * real address and title: those hold a room's code. So `set` comes first. `config` is for an older tag, which waits for it.
 */
function start(w: AnalyticsWindow, id: string, page: object): void {
  const layer = (w.dataLayer ??= []);
  // Google's script reads the `arguments` object itself, not an array.
  const gtag: Gtag = (w.gtag = function () {
    // eslint-disable-next-line prefer-rest-params
    layer.push(arguments);
  });
  gtag('consent', 'default', { analytics_storage: 'granted', ad_storage: 'denied', ad_user_data: 'denied', ad_personalization: 'denied' });
  gtag('set', { ...page, allow_google_signals: false, allow_ad_personalization_signals: false });
  gtag('js', new Date());
  gtag('config', id, page);
  const script = document.createElement('script');
  script.async = true;
  script.src = `https://www.googletagmanager.com/gtag/js?id=${id}`;
  document.head.append(script);
}

export function sendScreen(pathname: string, id = GA_ID): void {
  if (!id) return;
  const w = window as unknown as AnalyticsWindow;
  w[`ga-disable-${id}`] = false;
  const screen = screenOf(pathname);
  const page = { page_location: window.location.origin + screen, page_title: screen, page_referrer: referrerOf(document.referrer, window.location.origin) };
  if (!w.gtag) return start(w, id, page);
  w.gtag('set', page);
  w.gtag('event', 'page_view', page);
}

/** The player's no: nothing more is sent, and Google's cookies go. */
export function stopStats(): void {
  if (!GA_ID) return;
  (window as unknown as AnalyticsWindow)[`ga-disable-${GA_ID}`] = true;
  const parts = window.location.hostname.split('.');
  for (const name of document.cookie.split('; ').map((c) => c.split('=')[0]).filter((n) => /^_ga(_|$)/.test(n))) {
    document.cookie = `${name}=; Max-Age=0; path=/`;
    for (let i = 0; i < parts.length - 1; i++) document.cookie = `${name}=; Max-Age=0; path=/; domain=.${parts.slice(i).join('.')}`;
  }
}

/** The browser itself says no for the player (Global Privacy Control, Do Not Track): then nobody asks. */
export const browserRefuses = (): boolean =>
  (navigator as Navigator & { globalPrivacyControl?: boolean }).globalPrivacyControl === true || navigator.doNotTrack === '1';
