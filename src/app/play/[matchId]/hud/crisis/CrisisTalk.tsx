'use client';

import { useEffect, useState, useSyncExternalStore } from 'react';
import { relayStore } from '@/lib/relayClient';
import { toggleMuted } from '@/lib/muted';
import { CHAIR_SHORT } from '@/lib/crisis';
import { getCountry } from '@/config/countries';
import { MAP_MARKS, type ChatChannel } from '@/shared/types';
import { MARK_TEXT, QUICK_TEXT } from '@/shared/talk';
import type { GameController } from '../../game/controller';
import NationEmblem from '@/app/components/NationEmblem';
import type { CrisisDesk, CrisisHud } from '../../game/theatre/desk';
import { talkLines, type TalkLine } from './talkLines';
import { WHEEL_PHRASES } from '../../game/theatre/words';
import { HudButton, HudFact, HudLabel, HudNote, KeyCap, POPOVER } from '../ui';

const channelWord = (c: ChatChannel | undefined): string | null => (c === undefined || c === 'all' ? 'To all' : c === 'presidents' ? 'Presidents' : typeof c === 'object' && 'chair' in c ? `To ${CHAIR_SHORT[c.chair]}` : null);

interface Said extends TalkLine {
  who: string | null;
  /** Another person (ChatMessage.person): a press on the name offers to mute him. */
  other: string | null;
  /** Said to everybody: whose side he is on. */
  country: string | null;
  text: string;
  channel: string | null;
  at: { x: number; y: number } | null;
  /** An enemy that was found there. */
  foe?: number;
}

const UNDO_MS = 6000;

/** The talk of the own side: the last two lines are always up, whoever said them: a person, a bot, or the war itself. A question and its answer stay together for a moment. */
export default function CrisisTalk({ crisis, desk, online, more, brief, single = false, roomy = false, touch, onGo, onTalk }: { crisis: CrisisHud; desk: CrisisDesk; online: boolean; more: boolean; /** One line: a list needs the room. */ brief: boolean; /** One line of talk, or what the chair is for, and nothing over it: the map is right above. */ single?: boolean; /** In a narrow column a line may take two rows on a low screen too. */ roomy?: boolean; touch: boolean; onGo: (at: { x: number; y: number }) => void; onTalk: () => void }) {
  const relay = useSyncExternalStore(relayStore.subscribe, relayStore.getSnapshot, relayStore.getServerSnapshot);
  /** The name that was pressed; once he is muted, until when that can be taken back here. */
  const [asked, setPicked] = useState<{ name: string; id: string; doneUntilMs: number | null } | null>(null);
  const picked = asked && (asked.doneUntilMs === null || crisis.nowMs < asked.doneUntilMs) ? asked : null;
  const done = picked?.doneUntilMs != null;
  const wall = performance.timeOrigin;
  const lines: Said[] = [
    ...crisis.lines.map((l) => ({ key: `b${l.id}`, who: l.who, person: l.kept, other: null, country: null, text: l.text, channel: null, at: l.at, foe: l.foe, ms: l.bornMs })),
    ...(online ? relay.chat : [])
      .map((l) => {
        const by = l.pingBy ?? l.fromId;
        // The line of a mark begins with the name: here it stands apart, to be pressed.
        const text = l.pingBy !== undefined && l.text.startsWith(l.name) ? l.text.slice(l.name.length).replace(/^:? /, '') : l.text;
        return { key: `r${l.id}`, who: by === null ? null : l.name, person: by !== null, other: by !== relay.playerId ? (l.person ?? by) : null, country: by !== null && l.pingBy === undefined && (l.channel === undefined || l.channel === 'all') ? desk.countryOf(by) : null, text, channel: l.fromId === null ? null : channelWord(l.channel), at: l.pingAt ?? null, ms: l.receivedAt - wall };
      }),
  ];
  // The HUD is drawn again four times a second: that is its clock.
  const said = talkLines(lines, crisis.nowMs, more ? 6 : brief ? 1 : 2);
  // One line on a phone held sideways: the word of a person before that of a bot.
  const word = said.findLast((l) => l.person) ?? said.at(-1);
  if (single && crisis.job && !word?.person)
    return (
      <HudNote role="status" tone="main" className="min-w-0 flex-1">
        {crisis.job}
      </HudNote>
    );
  return (
    <div className="flex w-full min-w-0 max-w-[28rem] flex-col items-start gap-1">
      {picked && (
        <div role="group" aria-label={`About ${picked.name}`} className="pointer-events-auto flex shrink-0 items-center gap-0.5">
          <HudButton
            label={done ? `Unmute ${picked.name}` : `Mute ${picked.name}`}
            tone={done ? 'plain' : 'danger'}
            className={touch ? 'h-11' : 'h-9'}
            onClick={() => {
              toggleMuted(picked.name, picked.id);
              setPicked(done ? null : { ...picked, doneUntilMs: crisis.nowMs + UNDO_MS });
            }}
          />
          <HudButton icon="close" iconOnly label="Close" className={touch ? 'h-11' : 'h-9'} onClick={() => setPicked(null)} />
        </div>
      )}
      <div className="flex w-full min-w-0 items-end gap-1.5">
      {!touch && <HudButton icon="chat" iconOnly label="Talk to your side" k="I" title="Phrases and marks (I)" className="h-9 shrink-0" onClick={onTalk} />}
      <ol role="log" aria-live="polite" aria-label="Talk of your side" className="flex min-w-0 flex-1 flex-col gap-0.5 short:[&>li:not([data-single])]:hidden">
        {(single && !more ? said.filter((l) => l === word) : said).map((l) => (
          <li key={l.key} data-keep data-single={l === word || undefined} className={`relative w-fit max-w-full bg-[var(--plate)] px-2.5 text-left text-[14px] leading-snug [overflow-wrap:anywhere] ${single ? 'py-0.5' : 'py-1'} ${l.at ? 'pointer-coarse:grid pointer-coarse:min-h-9 pointer-coarse:content-center' : ''} ${l.who ? 'text-[var(--text-strong)]' : 'text-[var(--cta)]'}`}>
            {/* A button in the text begins a line of its own: in the one row the name stands beside it, and two lines are all. */}
            <div className={single ? 'flex items-baseline gap-1' : `line-clamp-2 ${roomy ? '' : 'short:line-clamp-1'}`}>
            {l.channel && <HudFact tone="main" className="shrink-0">{l.channel} </HudFact>}
            {l.country && <span className="mr-1 inline-block align-[-2px]" title={getCountry(l.country).name}><NationEmblem nation={l.country} size={14} /></span>}
            {l.who && l.other !== null ? (
              <button type="button" title={`Mute ${l.who}`} onClick={() => setPicked({ name: l.who!, id: l.other!, doneUntilMs: null })} className="pointer-events-auto relative z-[1] hover:underline pointer-coarse:py-1.5">
                <HudLabel className="text-[var(--info)]">{l.who}: </HudLabel>
              </button>
            ) : (
              l.who && <HudLabel className="shrink-0 text-[var(--info)]">{l.who}: </HudLabel>
            )}
            {l.at ? (
              <button type="button" title={l.foe === undefined ? 'Go there' : 'Take aim at it'} onClick={() => (l.foe === undefined ? onGo(l.at!) : desk.aimFound(l.at!, l.foe))} className="pointer-events-auto text-left pointer-coarse:after:absolute pointer-coarse:after:inset-x-0 pointer-coarse:after:-inset-y-1 hover:text-[var(--cta-hover)]">
                {single ? <span className="line-clamp-2">{l.text}</span> : l.text}
              </button>
            ) : (
              single ? <span className="line-clamp-2 min-w-0">{l.text}</span> : l.text
            )}
            </div>
          </li>
        ))}
      </ol>
      </div>
    </div>
  );
}

/** Eight phrases and five marks: a word to the own side without typing. Bots act on a mark, people see and hear it. */
export function TalkBoard({ ctrl, mark, touch, onWrite }: { ctrl: GameController; /** The place they go to. */ mark: CrisisHud['mark']; touch: boolean; onWrite?: () => void }) {
  // Only now is it known what the board covers.
  useEffect(() => {
    ctrl.markTalk();
    ctrl.refreshHud();
  }, [ctrl]);
  const tall = touch ? 'h-12 short:h-11' : 'h-10';
  return (
    <div role="dialog" aria-label="Talk to your side" data-keep className={`${POPOVER} flex w-full max-w-[520px] flex-col gap-2 p-2.5 short:max-w-none short:gap-1 short:p-1.5`}>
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
      {mark && (
        <p className="flex min-w-0 items-baseline gap-2">
          <HudLabel tone="main" className="truncate text-[17px]">Mark {mark.name}</HudLabel>
          <HudFact className="shrink-0">or {touch ? 'tap' : 'click'} another place</HudFact>
        </p>
      )}
      <div className="grid grid-cols-5 gap-1 max-[479px]:grid-cols-3 short:grid-cols-5">
        {MAP_MARKS.map((m) => (
          <HudButton key={m} label={MARK_TEXT[m]} off={mark?.off.includes(m)} tone={m === 'danger' ? 'danger' : m === 'attack' && !mark?.off.includes(m) ? 'main' : 'plain'} className={`${tall} px-1`} onClick={() => ctrl.markMap(m)} />
        ))}
      </div>
    </div>
  );
}
