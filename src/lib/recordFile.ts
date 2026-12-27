/**
 * The record as a file: what Settings > Data saves and takes back. The file comes from outside, so every field goes
 * through the same validators as the browser's own storage, and nothing is written before the whole file has been read.
 */
import { CAMPAIGN_KEY, campaignProgress, wonCount, type CampaignProgress } from './campaign';
import { CAREER_KEY, career, type Career } from './career';
import { CONTACTS_KEY, contactsStore, type Contacts } from './contacts';
import { HISTORY_KEY, historyStore, type HistoryEntry } from './history';
import { isObject, type LocalStore } from './localStore';
import { PROFILE_KEY, profileStore, replaceProfile, type Profile } from './profile';

/** A full record is a tenth of this. */
export const RECORD_MAX_BYTES = 1_000_000;

export interface PlayerRecord {
  profile: Profile;
  history: HistoryEntry[];
  career: Career;
  contacts: Contacts;
  campaign: CampaignProgress;
}

export const recordText = (): string =>
  JSON.stringify(
    { [PROFILE_KEY]: profileStore.get(), [HISTORY_KEY]: historyStore.get(), [CAREER_KEY]: career.get(), [CONTACTS_KEY]: contactsStore.get(), [CAMPAIGN_KEY]: campaignProgress.get() },
    null,
    2,
  );

/** The record in a file, or null when it is not one: every part has to be there and to be what its name says. A part never used is null in older files. */
export function readRecord(text: string): PlayerRecord | null {
  if (text.length > RECORD_MAX_BYTES) return null;
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return null;
  }
  if (!isObject(raw)) return null;
  const part = <T>(key: string, store: LocalStore<T>) => (!Object.hasOwn(raw, key) ? null : raw[key] === null ? store.initial : store.parse(raw[key]));
  const profile = profileStore.parse(raw[PROFILE_KEY]);
  const history = part(HISTORY_KEY, historyStore);
  const driven = part(CAREER_KEY, career);
  const contacts = part(CONTACTS_KEY, contactsStore);
  const campaign = part(CAMPAIGN_KEY, campaignProgress);
  if (!profile || !history || !driven || !contacts || !campaign) return null;
  // Battles that are all unreadable would silently empty the record.
  if (history.length === 0 && Array.isArray(raw[HISTORY_KEY]) && raw[HISTORY_KEY].length > 0) return null;
  return { profile, history, career: driven, contacts, campaign };
}

/** What is in it, for the question before it replaces the present one. */
export function recordSummary(r: PlayerRecord): string {
  const some = (n: number, one: string, more = `${one}s`) => `${n} ${n === 1 ? one : more}`;
  return `${r.profile.callSign}: ${some(r.history.length, 'battle')}, ${some(Object.keys(r.career.medals).length, 'medal')}, ${some(wonCount(r.campaign), 'campaign operation')} won`;
}

export function replaceRecord(r: PlayerRecord): void {
  replaceProfile(r.profile);
  historyStore.set(r.history);
  career.set(r.career);
  contactsStore.set(r.contacts);
  campaignProgress.set(r.campaign);
}
