import type { Metadata } from 'next';
import { pageMetadata } from '@/lib/pageMetadata';
import MatchesClient from '@/app/matches/MatchesClient';

export const metadata: Metadata = pageMetadata('Matches', 'Open briefings you can join right now, and the battles being fought.');

export default function MatchesPage() {
  return <MatchesClient />;
}
