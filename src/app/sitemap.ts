import type { MetadataRoute } from 'next';
import { SITE_URL } from '@/lib/siteUrl';

/** The public, lasting pages (rooms, invites and matches are not listed: see robots.ts). */
export default function sitemap(): MetadataRoute.Sitemap {
  return ['/', '/play', '/matches', '/skirmish'].map((path) => ({ url: new URL(path, SITE_URL).href }));
}
