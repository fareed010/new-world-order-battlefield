/**
 * Absolute base for link-preview URLs, robots.txt and the sitemap: NEXT_PUBLIC_SITE_URL, else the
 * Vercel production domain, else the deployment's own URL (previews), else local dev. Setting
 * metadataBase turns off Next's own Vercel fallback, so it is repeated here.
 */
export const SITE_URL =
  process.env.NEXT_PUBLIC_SITE_URL ??
  (process.env.VERCEL_PROJECT_PRODUCTION_URL
    ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`
    : process.env.VERCEL_URL
      ? `https://${process.env.VERCEL_URL}`
      : 'http://localhost:3000');
