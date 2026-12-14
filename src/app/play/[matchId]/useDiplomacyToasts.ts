'use client';

import { useEffect } from 'react';
import { dismissToastKey, showToast, type ToastAction } from '@/app/toasts/toastStore';
import type { GameController } from './game/controller';

/**
 * DiplomacyToasts (backlog M3.4): turns the controller's per-tick diplomacy and staff events into
 * app toasts. An incoming proposal carries Accept / Decline for the President, "Suggest accept" for
 * other seats online. Nothing here enters React state; the toast store is framework-free.
 */
export function useDiplomacyToasts(ctrl: GameController, onOpenPanel?: () => void): void {
  useEffect(() => {
    return ctrl.onDiplomacyEvent((ev) => {
      const actions: ToastAction[] = [];
      if ((ev.kind === 'proposal_in' || ev.kind === 'proposal_group') && ev.nationId) {
        const id = ev.nationId;
        if (ev.kind === 'proposal_in' && ctrl.canActDiplomacy()) {
          actions.push({ label: 'Accept', onClick: () => ctrl.respondAlliance(id, true) });
          actions.push({ label: 'Decline', onClick: () => ctrl.respondAlliance(id, false) });
        } else if (ev.kind === 'proposal_group' && ctrl.canActDiplomacy()) {
          actions.push({ label: 'Veto', onClick: () => ctrl.vetoProposal(id) });
        } else if (ctrl.canSuggest()) {
          actions.push({
            label: ev.kind === 'proposal_in' ? 'Suggest accept' : 'Suggest veto',
            onClick: () => ctrl.suggestToPresident(ev.kind === 'proposal_in' ? 'accept' : 'veto', id),
          });
        }
        if (onOpenPanel) actions.push({ label: 'Diplomacy', onClick: onOpenPanel });
      }
      for (const key of ev.clears ?? []) dismissToastKey(key);
      showToast({
        key: ev.key,
        title: ev.title,
        body: ev.body,
        tone: ev.tone,
        ...(actions.length ? { actions } : {}),
        // An offer to answer stays up as long as it lasts (a newer toast with its key, e.g.
        // "declined" or "expired", replaces it; "Alliance formed" clears it).
        ...(actions.length && ev.expiresInS ? { durationMs: diplomacyToastMs(ev.expiresInS) } : {}),
      });
    });
  }, [ctrl, onOpenPanel]);
}

/** How long an answerable proposal toast stays up: the offer's remaining time (at least 8 s). */
export function diplomacyToastMs(expiresInS: number): number {
  return Math.max(8000, Math.round(expiresInS * 1000));
}
