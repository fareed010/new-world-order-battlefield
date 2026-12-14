'use client';

/**
 * Abstract nation emblem (no flags): the homepage's rotated square with a chevron, in the nation's
 * colour. Decorative; the nation name always sits next to it.
 */
export default function NationEmblem({ color, size = 28, dim = false }: { color: string; size?: number; dim?: boolean }) {
  return (
    <svg viewBox="0 0 32 32" width={size} height={size} aria-hidden className="shrink-0" style={{ opacity: dim ? 0.55 : 1 }}>
      <rect x="6" y="6" width="20" height="20" rx="2" transform="rotate(45 16 16)" fill="#0D131A" stroke={color} strokeWidth="2" />
      <rect x="11" y="11" width="10" height="10" rx="1" transform="rotate(45 16 16)" fill={color} opacity="0.35" />
      <path d="M10 18 L16 12 L22 18" fill="none" stroke={color} strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M12 22 L16 18 L20 22" fill="none" stroke={color} strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" opacity="0.8" />
    </svg>
  );
}
