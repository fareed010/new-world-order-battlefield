import type { Metadata } from 'next';
import { PREVIEW } from './preview';

export const SITE_NAME = 'New World Order Battlefield';

/**
 * A page's own metadata with matching link-preview tags (polish loop 53). Next.js keeps the parent's
 * openGraph object whole when a page sets none, so an invite link unfurled in a chat app showed the
 * homepage title and description. Every page with its own title goes through here, so og:title and
 * og:description cannot drift from <title> and the description. A page's own openGraph replaces the
 * inherited one whole, so the picture is named here again.
 */
export function pageMetadata(title: string, description: string, extra: Omit<Metadata, 'title' | 'description' | 'openGraph'> = {}): Metadata {
  return {
    ...extra,
    title,
    description,
    openGraph: {
      siteName: SITE_NAME,
      type: 'website',
      url: './',
      title: `${title} · ${SITE_NAME}`,
      description,
      images: [PREVIEW],
    },
  };
}
