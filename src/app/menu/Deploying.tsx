/** From the press of PLAY until the battle is there (globals.css .deploying): earth/stage.ts draws the same over the page change. */
export function Deploying({ to, who, children = 'Deploying' }: { to: string; who?: string; children?: string }) {
  return (
    <div role="status" className="deploying">
      <p className="deploying-now">{children}</p>
      <p className="deploying-to">{to}</p>
      <p className="deploying-who">{who}</p>
      <div aria-hidden className="deploying-bar">
        <i />
      </div>
    </div>
  );
}
