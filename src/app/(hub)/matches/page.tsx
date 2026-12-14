import type { Metadata } from 'next';
import MatchesClient from '@/app/matches/MatchesClient';

export const metadata: Metadata = {
  title: 'Matches',
  description: 'Open briefings you can join right now, and the battles being fought.',
};

export default function MatchesPage() {
  return <MatchesClient />;
}
