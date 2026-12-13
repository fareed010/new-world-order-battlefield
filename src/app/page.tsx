import Link from 'next/link';
import { COUNTRY_IDS, getCountry } from '@/config/countries';

export default function Home() {
  return (
    <main className="flex flex-1 flex-col items-center justify-center gap-10 bg-[#05080c] px-6 py-24 text-slate-200 [background-image:linear-gradient(rgba(45,212,191,0.05)_1px,transparent_1px),linear-gradient(90deg,rgba(45,212,191,0.05)_1px,transparent_1px)] [background-size:32px_32px]">
      <div className="flex flex-col items-center gap-3 text-center">
        <p className="font-mono text-xs uppercase tracking-[0.5em] text-teal-400/70">Real-time strategy</p>
        <h1 className="text-5xl font-black uppercase tracking-tight text-slate-100 sm:text-6xl">Frontline Command</h1>
        <p className="max-w-md text-slate-400">
          Choose a nation, raise a base and outmaneuver your rivals in deterministic multiplayer battles.
        </p>
      </div>

      <ul className="flex flex-wrap justify-center gap-2">
        {COUNTRY_IDS.map((id) => {
          const c = getCountry(id);
          return (
            <li
              key={id}
              className="rounded-sm border border-slate-800 bg-slate-950/70 px-3 py-1 font-mono text-xs uppercase tracking-widest"
              style={{ color: c.color }}
            >
              {c.name}
            </li>
          );
        })}
      </ul>

      <Link
        href="/lobby"
        className="rounded-sm border border-teal-400/60 bg-teal-500/15 px-8 py-3 font-mono text-sm uppercase tracking-[0.3em] text-teal-100 transition hover:bg-teal-500/30"
      >
        Enter the lobby
      </Link>
    </main>
  );
}
