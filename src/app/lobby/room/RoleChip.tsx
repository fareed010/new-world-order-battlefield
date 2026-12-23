/** Read-only role chip: "{title}: {holder}", chosen (amber) or auto. */
export default function RoleChip({ title, holder, claimed, small }: { title: string; holder?: string | null; claimed: boolean; small?: boolean }) {
  return (
    <span
      title={claimed ? 'Claimed in the lobby' : 'Assigned automatically by join order; claim a role to change it.'}
      className={`lobby-word inline-flex items-center gap-1.5 bg-[var(--wash)] px-2.5 ${small ? 'py-1' : 'py-1.5'} ${
        claimed ? 'text-[var(--text-strong)]' : 'text-[var(--text)]'
      }`}
    >
      <span>
        {title}
        {holder ? `: ${holder}` : ''}
      </span>
      <span className={claimed ? 'text-[var(--cta)]' : 'text-[var(--text-muted)]'}>
        {claimed ? 'Chosen' : 'Auto'}
      </span>
    </span>
  );
}
