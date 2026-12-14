/** Read-only role chip: "{title}: {holder}", CLAIMED (solid) or AUTO (dashed). */
export default function RoleChip({ title, holder, claimed, small }: { title: string; holder?: string | null; claimed: boolean; small?: boolean }) {
  return (
    <span
      title={claimed ? 'Claimed in the lobby' : 'Assigned automatically by join order; claim a role to change it.'}
      className={`inline-flex items-center gap-1.5 rounded-sm border px-2 ${small ? 'py-0.5 text-[12px]' : 'py-1 text-[13px]'} ${
        claimed ? 'border-[var(--line-strong)] bg-[var(--panel-raised)] text-[var(--text-strong)]' : 'border-dashed border-[var(--line-strong)] text-[var(--text)]'
      }`}
    >
      <span className="font-semibold">
        {title}
        {holder ? `: ${holder}` : ''}
      </span>
      <span className={`font-mono text-[11px] font-semibold tracking-wide ${claimed ? 'text-[var(--accent)]' : 'text-[var(--text-muted)]'}`}>
        {claimed ? 'CLAIMED' : 'AUTO'}
      </span>
    </span>
  );
}
