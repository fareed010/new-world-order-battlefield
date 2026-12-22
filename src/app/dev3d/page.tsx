import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { pageMetadata } from '@/lib/pageMetadata';
import Dev3DClient from './Dev3DClient';

export const metadata: Metadata = pageMetadata('3D workbench', 'Render modules of the 3D battlefield, one at a time or together.', {
  robots: { index: false, follow: false },
});

/** Workbench for the 3D battlefield (URL parameters: ./params.ts). Development only. */
export default function Dev3DPage() {
  if (process.env.NODE_ENV === 'production') notFound();
  return (
    <div className="fixed inset-0 bg-black text-slate-200">
      <Dev3DClient />
    </div>
  );
}
