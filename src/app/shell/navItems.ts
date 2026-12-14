/** The five hub tabs (docs/player-flows.md D11): the single source for AppNav and TabBar. */
export type NavIconId = 'home' | 'play' | 'matches' | 'profile' | 'settings';

export interface NavItem {
  href: string;
  label: string;
  icon: NavIconId;
  match: (pathname: string) => boolean;
}

export const NAV_ITEMS: readonly NavItem[] = [
  { href: '/', label: 'Home', icon: 'home', match: (p) => p === '/' },
  // /play only: /play/<matchId> is the game (no shell).
  { href: '/play', label: 'Play', icon: 'play', match: (p) => p === '/play' || p.startsWith('/skirmish') },
  { href: '/matches', label: 'Matches', icon: 'matches', match: (p) => p.startsWith('/matches') },
  { href: '/profile', label: 'Profile', icon: 'profile', match: (p) => p.startsWith('/profile') },
  { href: '/settings', label: 'Settings', icon: 'settings', match: (p) => p.startsWith('/settings') },
];
