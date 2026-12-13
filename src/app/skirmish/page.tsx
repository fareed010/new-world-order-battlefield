import type { Metadata } from 'next';
import SkirmishClient from './SkirmishClient';

export const metadata: Metadata = {
  title: 'Skirmish',
  description: 'Single-player battle against AI commanders.',
};

export default function SkirmishPage() {
  return (
    <div className="flex flex-1 flex-col bg-[#05080c] text-slate-200 [background-image:linear-gradient(rgba(45,212,191,0.05)_1px,transparent_1px),linear-gradient(90deg,rgba(45,212,191,0.05)_1px,transparent_1px)] [background-size:32px_32px]">
      <SkirmishClient />
    </div>
  );
}
