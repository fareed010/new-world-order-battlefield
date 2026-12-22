'use client';

import { useEffect } from 'react';
import { dismissToast, dismissToastKey, showToast, toastStore, type ToastAction } from '@/app/toasts/toastStore';
import type { GameController } from './game/controller';

/**
 * DiplomacyToasts (backlog M3.4): turns the controller's per-tick diplomacy and staff events into
 * app toasts. An incoming proposal carries Accept / Decline for the President, "Suggest accept" for
 * other seats online. Nothing here enters React state; the toast store is framework-free.
 * Toasts with buttons are dismissed when the match view unmounts (Leave, Back to HQ, the next
 * match): their buttons act on this controller, and a disposed one would swallow the click.
 * `offersPinned`: the HUD holds open offers on screen itself (OfferPins), so they get no toast.
 */
export function useDiplomacyToasts(ctrl: GameController, onOpenPanel: (() => void) | undefined, offersPinned: boolean): void {
  useEffect(() => {
    const shown = new Set<number>();
    /** Latest toast id per key: a re-sent offer whose toast the player closed is not shown again. */
    const byKey = new Map<string, number>();
    /** Runs `fn` only while the controller is live. */
    const live = (fn: () => void) => () => {
      if (!ctrl.isDisposed) fn();
    };
    const unsubscribe = ctrl.onDiplomacyEvent((ev) => {
      if (ev.reemit) {
        const prev = byKey.get(ev.key);
        if (prev !== undefined && !toastStore.getSnapshot().some((t) => t.id === prev)) return;
      }
      for (const key of ev.clears ?? []) dismissToastKey(key);
      // The break banner says it, and stays up as long as the notice runs.
      if (ev.kind === 'leave_notice') return;
      if (offersPinned && (ev.kind === 'proposal_in' || ev.kind === 'proposal_group')) return;
      const actions: ToastAction[] = [];
      if ((ev.kind === 'proposal_in' || ev.kind === 'proposal_group') && ev.nationId) {
        const id = ev.nationId;
        // The buttons follow the roles at emit time (the controller re-emits open offers when the
        // local seat's roles change); each click re-reads them, so a stale button still does the
        // right thing: answer as President, else suggest to the President.
        const answerOrSuggest = (answer: () => void, suggest: 'accept' | 'veto' | null) =>
          live(() => {
            if (ctrl.canActDiplomacy()) answer();
            else if (suggest && ctrl.canSuggest()) ctrl.suggestToPresident(suggest, id);
          });
        if (ev.kind === 'proposal_in' && ctrl.canActDiplomacy()) {
          actions.push({ label: 'Accept', onClick: answerOrSuggest(() => ctrl.respondAlliance(id, true), 'accept') });
          actions.push({ label: 'Decline', onClick: answerOrSuggest(() => ctrl.respondAlliance(id, false), null) });
        } else if (ev.kind === 'proposal_group' && ctrl.canActDiplomacy()) {
          actions.push({ label: 'Veto', onClick: answerOrSuggest(() => ctrl.vetoProposal(id), 'veto') });
        } else if (ctrl.canSuggest()) {
          const suggest = ev.kind === 'proposal_in' ? 'accept' : 'veto';
          actions.push({
            label: ev.kind === 'proposal_in' ? 'Suggest accept' : 'Suggest veto',
            onClick: live(() => {
              if (!ctrl.canActDiplomacy()) ctrl.suggestToPresident(suggest, id);
              else if (suggest === 'accept') ctrl.respondAlliance(id, true);
              else ctrl.vetoProposal(id);
            }),
          });
        }
        if (onOpenPanel) actions.push({ label: 'Open Players', onClick: live(onOpenPanel) });
      }
      const toastId = showToast({
        key: ev.key,
        title: ev.title,
        body: ev.body,
        tone: ev.tone,
        ...(actions.length ? { actions } : {}),
        // An offer to answer stays up as long as it lasts (a newer toast with its key, e.g.
        // "declined" or "expired", replaces it; "Alliance formed" clears it).
        // expiresInS is wall seconds (the controller scales it by the skirmish speed); a paused
        // skirmish or a stalled online match freezes it: the toast stays up until the game runs again
        // and the controller re-emits it with the game seconds left.
        ...(ev.frozen && ev.expiresInS ? { durationMs: 0 } : actions.length && ev.expiresInS ? { durationMs: diplomacyToastMs(ev.expiresInS) } : {}),
        // Offers count down live (the Players drawer shows the same seconds).
        ...(!ev.frozen && ev.expiresInS && (ev.kind === 'proposal_in' || ev.kind === 'proposal_out') ? { endsAt: Date.now() + ev.expiresInS * 1000 } : {}),
      });
      byKey.set(ev.key, toastId);
      if (actions.length) shown.add(toastId);
    });
    // The window shrank below the pinned layout with an offer open: it needs its toast now.
    if (!offersPinned) ctrl.reemitOffers();
    return () => {
      unsubscribe();
      for (const id of shown) dismissToast(id);
      shown.clear();
    };
  }, [ctrl, onOpenPanel, offersPinned]);
}

/** How long an answerable proposal toast stays up: the offer's remaining time (at least 8 s). */
export function diplomacyToastMs(expiresInS: number): number {
  return Math.max(8000, Math.round(expiresInS * 1000));
}
