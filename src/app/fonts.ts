import { Geist, Geist_Mono } from 'next/font/google';

/** The app's fonts, shared by the root layout and global-error (which replaces the root layout). */
export const geistSans = Geist({
  variable: '--font-geist-sans',
  subsets: ['latin'],
});

export const geistMono = Geist_Mono({
  variable: '--font-geist-mono',
  subsets: ['latin'],
});
