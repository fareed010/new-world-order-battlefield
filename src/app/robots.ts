import type { MetadataRoute } from 'next';
import { SITE_URL } from '@/lib/siteUrl';

/** Invite, briefing and match pages are short-lived and carry room codes: keep crawlers off them. */
export default function robots(): MetadataRoute.Robots {
  return {
    rules: [{ userAgent: '*', allow: '/', disallow: ['/join/', '/play/', '/lobby'] }],
    sitemap: new URL('/sitemap.xml', SITE_URL).href,
  };
}
