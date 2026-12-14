'use client';

/**
 * Role chips (backlog M3.4, design (i) "RoleBadges"): the generic role titles a seat holds, in role
 * order. Display strings only; role masks never reach React state.
 */
const TONE: Record<string, string> = {
  president: 'border-[#f2b544]/60 bg-[#f2b544]/10 text-[#f2b544]',
  premier: 'border-sky-400/50 bg-sky-400/10 text-sky-200',
  mining: 'border-emerald-400/50 bg-emerald-400/10 text-emerald-200',
  military: 'border-rose-400/50 bg-rose-400/10 text-rose-200',
};

export default function RoleBadges({
  roles,
  empty = 'Observer',
  dim = false,
}: {
  roles: readonly { key: string; title: string }[];
  /** Shown when the seat holds no role. */
  empty?: string;
  dim?: boolean;
}) {
  if (!roles.length) {
    return <span className="rounded-sm border border-slate-700 px-1.5 font-mono text-[10px] uppercase tracking-wider text-slate-400">{empty}</span>;
  }
  return (
    <span className={`inline-flex flex-wrap items-center gap-1 ${dim ? 'opacity-50' : ''}`}>
      {roles.map((r) => (
        <span
          key={r.key}
          className={`rounded-sm border px-1.5 font-mono text-[10px] uppercase tracking-wider ${TONE[r.key] ?? 'border-slate-600 text-slate-300'}`}
        >
          {r.title}
        </span>
      ))}
    </span>
  );
}
