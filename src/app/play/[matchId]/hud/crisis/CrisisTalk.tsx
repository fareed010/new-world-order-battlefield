'use client';

import { useSyncExternalStore } from 'react';
import { relayStore } from '@/lib/relayClient';
import { mutedStore } from '@/lib/muted';
import { CHAIR_SHORT } from '@/lib/crisis';
import { MAP_MARKS, type ChatChannel } from '@/shared/types';
import { MARK_TEXT, QUICK_TEXT } from '@/shared/talk';
import type { GameController } from '../../game/controller';
import type { CrisisHud } from '../../game/theatre/desk';
import { WHEEL_PHRASES } from '../../game/theatre/words';
import { HudButton, HudFact, HudLabel, KeyCap, POPOVER } from '../ui';

const channelWord = (c: ChatChannel | undefined): string | null => (c === undefined || c === 'all' ? 'To all' : c === 'presidents' ? 'Presidents' : typeof c === 'object' && 'chair' in c ? `To ${CHAIR_SHORT[c.chair]}` : null);

interface Said {
  key: string;
  who: string | null;
  text: string;
  channel: string | null;
  at: { x: number; y: number } | null;
  /** performance.now() of its arrival. */
  ms: number;
}

/** The talk of the own side: the last two lines are always up, whoever said them: a person, a bot, or the war itself. */
export default function CrisisTalk({ crisis, online, more, touch, onGo, onTalk }: { crisis: CrisisHud; online: boolean; more: boolean; touch: boolean; onGo: (at: { x: number; y: number }) => void; onTalk: () => void }) {
  const relay = useSyncExternalStore(relayStore.subscribe, relayStore.getSnapshot, relayStore.getServerSnapshot);
  const muted = useSyncExternalStore(mutedStore.subscribe, mutedStore.get, () => mutedStore.initial);
  const wall = performance.timeOrigin;
  const said: Said[] = [
    ...crisis.lines.map((l) => ({ key: `b${l.id}`, who: l.who, text: l.text, channel: null, at: l.at, ms: l.bornMs })),
    ...(online ? relay.chat : [])
      .filter((l) => l.fromId === null || !muted.includes(l.name))
      .map((l) => ({ key: `r${l.id}`, who: l.fromId === null ? null : l.name, text: l.text, channel: l.fromId === null ? null : channelWord(l.channel), at: l.pingAt ?? null, ms: l.receivedAt - wall })),
  ]
    .sort((a, b) => a.ms - b.ms)
    .slice(more ? -6 : -2);
  return (
    <div className="flex w-full min-w-0 max-w-[28rem] items-end gap-1.5">
      {!touch && <HudButton icon="chat" iconOnly label="Talk to your side" k="I" title="Phrases and marks (I)" className="h-9 shrink-0" onClick={onTalk} />}
      <ol role="log" aria-live="polite" aria-label="Talk of your side" className="flex min-w-0 flex-1 flex-col gap-0.5 short:[&>li:not(:last-child)]:hidden">
        {said.map((l) => {
          const line = (
            <>
              {l.channel && <HudFact tone="main">{l.channel} </HudFact>}
              {l.who && <HudLabel className="text-[var(--info)]">{l.who}: </HudLabel>}
              {l.text}
            </>
          );
          const box = `line-clamp-2 short:line-clamp-1 w-fit max-w-full bg-[var(--plate)] px-2.5 py-1 text-left text-[14px] leading-snug [overflow-wrap:anywhere] ${l.who ? 'text-[var(--text-strong)]' : 'text-[var(--cta)]'}`;
          return (
            <li key={l.key}>
              {l.at ? (
                <button type="button" title="Go there" onClick={() => onGo(l.at!)} className={`pointer-events-auto ${box} hover:text-[var(--cta-hover)]`}>
                  {line}
                </button>
              ) : (
                <p className={box}>{line}</p>
              )}
            </li>
          );
        })}
      </ol>
    </div>
  );
}

/** Eight phrases and five marks: a word to the own side without typing. Bots act on a mark, people see and hear it. */
export function TalkBoard({ ctrl, touch, onWrite }: { ctrl: GameController; touch: boolean; onWrite?: () => void }) {
  const tall = touch ? 'h-12 short:h-11' : 'h-10';
  return (
    <div role="dialog" aria-label="Talk to your side" className={`${POPOVER} flex w-full max-w-[520px] flex-col gap-2 p-2.5 short:max-w-none short:gap-1 short:p-1.5`}>
      <div className="flex items-center gap-2">
        <h2 className="hud-label min-w-0 flex-1 text-[20px]">To your side</h2>
        {onWrite && <HudButton icon="chat" label="Write" k="Enter" className={touch ? 'h-11' : 'h-8'} onClick={onWrite} />}
        <HudButton icon="close" iconOnly label="Close" className={touch ? 'h-11' : 'h-8'} onClick={() => ctrl.setTalk(false)} />
      </div>
      <div className="grid grid-cols-2 gap-1 short:grid-cols-4">
        {WHEEL_PHRASES.map((id, i) => (
          <button key={id} type="button" aria-keyshortcuts={String(i + 1)} onClick={() => ctrl.say(id)} className={`hud-btn justify-start text-left ${tall}`}>
            {!touch && <KeyCap k={String(i + 1)} />}
            <span className="min-w-0 flex-1 truncate">{QUICK_TEXT[id].replace(/\.$/, '')}</span>
          </button>
        ))}
      </div>
      <HudFact className="short:hidden">Mark the place {touch ? 'in the middle of the view' : 'under the pointer'}</HudFact>
      <div className="grid grid-cols-5 gap-1 max-[479px]:grid-cols-3 short:grid-cols-5">
        {MAP_MARKS.map((m) => (
          <HudButton key={m} label={MARK_TEXT[m]} tone={m === 'danger' ? 'danger' : m === 'attack' ? 'main' : 'plain'} className={`${tall} px-1`} onClick={() => ctrl.markMap(m)} />
        ))}
      </div>
    </div>
  );
}
