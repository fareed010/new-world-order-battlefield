import type { MetadataRoute } from 'next';

/** Web app manifest: name, colours and icons for "Add to Home Screen". */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'New World Order Battlefield',
    short_name: 'NWO Battlefield',
    start_url: '/',
    display: 'standalone',
    background_color: '#07090c',
    theme_color: '#07090c',
    icons: [
      { src: '/icon.svg', sizes: 'any', type: 'image/svg+xml' },
      { src: '/apple-icon', sizes: '180x180', type: 'image/png' },
    ],
  };
}
