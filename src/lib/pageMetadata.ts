import type { Metadata } from 'next';
import { alt as OG_ALT, contentType as OG_TYPE, size as OG_SIZE } from '@/app/opengraph-image';

export const SITE_NAME = 'New World Order Battlefield';

/**
 * A page's own metadata with matching link-preview tags (polish loop 53). Next.js keeps the parent's
 * openGraph object whole when a page sets none, so an invite link unfurled in a chat app showed the
 * homepage title and description. Every page with its own title goes through here, so og:title and
 * og:description cannot drift from <title> and the description. A page's own openGraph replaces the
 * inherited one whole, so the root opengraph-image card is named here again (else og:image goes too).
 */
export function pageMetadata(title: string, description: string, extra: Omit<Metadata, 'title' | 'description' | 'openGraph'> = {}): Metadata {
  return {
    ...extra,
    title,
    description,
    openGraph: {
      siteName: SITE_NAME,
      type: 'website',
      title: `${title} · ${SITE_NAME}`,
      description,
      images: [{ url: '/opengraph-image', width: OG_SIZE.width, height: OG_SIZE.height, type: OG_TYPE, alt: OG_ALT }],
    },
  };
}
