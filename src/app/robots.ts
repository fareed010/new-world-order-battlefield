import type { MetadataRoute } from 'next';
import { SITE_URL } from '@/lib/siteUrl';

/**
 * Briefing and match pages are short-lived and carry room codes: keep crawlers off them. Invitations are read by the crawlers that make
 * the preview of a link in a chat; the page itself asks not to be listed.
 */
export default function robots(): MetadataRoute.Robots {
  return {
    rules: [{ userAgent: '*', allow: '/', disallow: ['/play/', '/lobby'] }],
    sitemap: new URL('/sitemap.xml', SITE_URL).href,
  };
}
