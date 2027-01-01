/**
 * Release preflight rules (backlog M5.6, docs/release-checklist.md).
 *
 * Pure: every input (versions, file texts, environment) is passed in, so
 * scripts/__checks__/release.ts can drive each rule directly. scripts/preflight.ts gathers the real
 * inputs, prints the findings and then runs the npm checks. Nothing here deploys or touches the
 * network.
 */

/** The npm checks a release needs, in the order preflight runs them. */
export const PREFLIGHT_CHECKS = ['typecheck', 'lint', 'test:determinism', 'test:relay', 'build'] as const;
export type PreflightCheck = (typeof PREFLIGHT_CHECKS)[number];

/** The values the "Last release record" table in docs/release-checklist.md holds. */
export interface ReleaseVersions {
  protocolVersion: number;
  simVersion: number;
  contentHash: string;
  feedSchemaVersion: number;
}

export type FindingLevel = 'fail' | 'warn' | 'info';
export interface Finding {
  id: string;
  level: FindingLevel;
  message: string;
}

export interface ReleaseInputs {
  current: ReleaseVersions;
  /** DEFAULT_SETTINGS.master.muted (src/app/audio/settings.ts). */
  masterMutedByDefault: boolean;
  /** Text of src/shared/types.ts (the SIM_VERSION history comment). */
  typesSource: string;
  /** package.json "scripts". */
  scripts: Record<string, string>;
  /** Text of docs/release-checklist.md. */
  checklist: string;
  /** The day the card about the real conflict was last checked, how long it may stand, and today (YYYY-MM-DD). */
  realCrisis: { asOf: string; freshDays: number; today: string };
  /** The environment to judge (process.env in preflight). */
  env: Record<string, string | undefined>;
  /** --production: the environment must be the production one (missing or local values fail). */
  production: boolean;
}

const RECORD_KEYS: Record<string, keyof ReleaseVersions> = {
  PROTOCOL_VERSION: 'protocolVersion',
  SIM_VERSION: 'simVersion',
  SIM_CONTENT_HASH: 'contentHash',
  FEED_SCHEMA_VERSION: 'feedSchemaVersion',
};

/**
 * Reads the "Last release record" table: rows of the form "| `PROTOCOL_VERSION` | 27 |". Returns
 * undefined when the section or any of the four rows is missing or malformed.
 */
export function parseReleaseRecord(checklist: string): ReleaseVersions | undefined {
  const heading = /^##\s+(?:\d+\.\s+)?Last release record\s*$/m.exec(checklist);
  if (!heading) return undefined;
  const start = heading.index;
  const next = checklist.indexOf('\n## ', start + 1);
  const section = checklist.slice(start, next < 0 ? undefined : next);
  const out: Partial<Record<keyof ReleaseVersions, string | number>> = {};
  for (const m of section.matchAll(/^\|\s*`([A-Z_]+)`\s*\|\s*`?([0-9a-f]+)`?\s*\|/gm)) {
    const key = RECORD_KEYS[m[1]];
    if (!key) continue;
    if (key === 'contentHash') {
      if (!/^[0-9a-f]{8}$/.test(m[2])) return undefined;
      out[key] = m[2];
    } else {
      if (!/^\d+$/.test(m[2])) return undefined;
      out[key] = Number(m[2]);
    }
  }
  if (Object.values(RECORD_KEYS).some((k) => out[k] === undefined)) return undefined;
  return out as unknown as ReleaseVersions;
}

function isLocalHost(url: URL): boolean {
  const h = url.hostname.replace(/^\[|\]$/g, '');
  return h === 'localhost' || h === '0.0.0.0' || h === '::1' || h.startsWith('127.') || h.endsWith('.local');
}

/** Environment rules. Outside --production a problem is a warning (local runs use local values). */
export function envFindings(env: Record<string, string | undefined>, production: boolean): Finding[] {
  const out: Finding[] = [];
  const bad = (id: string, message: string) => out.push({ id, level: production ? 'fail' : 'warn', message });
  const blank = (v: string | undefined) => v === undefined || v.trim() === '';

  const relay = env.NEXT_PUBLIC_RELAY_URL;
  if (blank(relay)) {
    bad('env-relay-url', 'NEXT_PUBLIC_RELAY_URL is not set: the build falls back to ws://localhost:8080.');
  } else {
    let url: URL | undefined;
    try {
      url = new URL(relay!.trim());
    } catch {
      bad('env-relay-url', `NEXT_PUBLIC_RELAY_URL is not a URL: ${relay}`);
    }
    if (url && url.protocol !== 'wss:') {
      bad('env-relay-url', `NEXT_PUBLIC_RELAY_URL must use wss:// (an https page cannot open ws://): ${relay}`);
    } else if (url && isLocalHost(url)) {
      bad('env-relay-url', `NEXT_PUBLIC_RELAY_URL points at this machine: ${relay}`);
    }
  }

  const site = env.NEXT_PUBLIC_SITE_URL;
  if (!blank(site)) {
    let url: URL | undefined;
    try {
      url = new URL(site!.trim());
    } catch {
      bad('env-site-url', `NEXT_PUBLIC_SITE_URL is not a URL: ${site}`);
    }
    if (url && (url.protocol !== 'https:' || isLocalHost(url))) {
      bad('env-site-url', `NEXT_PUBLIC_SITE_URL must be the public https origin: ${site}`);
    }
  } else if (production) {
    out.push({
      id: 'env-site-url',
      level: 'info',
      message: 'NEXT_PUBLIC_SITE_URL is unset: link previews use the Vercel production URL.',
    });
  }

  const minPlayers = env.MIN_PLAYERS;
  if (!blank(minPlayers)) {
    const n = Number(minPlayers);
    if (!Number.isInteger(n) || n < 2) {
      bad('env-min-players', `MIN_PLAYERS=${minPlayers}: the public relay needs at least 2 (1 is for solo testing only).`);
    }
  }
  if (!blank(env.FLY_APP_NAME) && env.TRUST_PROXY === '1') {
    out.push({
      id: 'env-trust-proxy',
      level: 'warn',
      message: 'TRUST_PROXY=1 on Fly.io is not needed: the relay already trusts fly-client-ip there.',
    });
  }
  return out;
}

/** Every static release rule; the npm checks are run separately by preflight. */
export function releaseFindings(input: ReleaseInputs): Finding[] {
  const out: Finding[] = [];
  const { current } = input;

  if (!input.masterMutedByDefault) {
    out.push({
      id: 'audio-muted',
      level: 'fail',
      message: 'Audio must start muted: DEFAULT_SETTINGS.master.muted is false (src/app/audio/settings.ts).',
    });
  }

  if (!new RegExp(`^\\s*\\*\\s*${current.simVersion}:`, 'm').test(input.typesSource)) {
    out.push({
      id: 'sim-history',
      level: 'fail',
      message: `SIM_VERSION ${current.simVersion} has no line in the history comment above it (src/shared/types.ts).`,
    });
  }

  const start = input.scripts['relay:start'];
  if (!start || /\bwatch\b/.test(start)) {
    out.push({
      id: 'relay-start',
      level: 'fail',
      message: 'package.json needs a "relay:start" script without watch mode (the relay host runs it).',
    });
  }

  for (const cmd of [...PREFLIGHT_CHECKS, 'preflight']) {
    if (!input.checklist.includes(`npm run ${cmd}`)) {
      out.push({ id: 'checklist-commands', level: 'fail', message: `docs/release-checklist.md does not list \`npm run ${cmd}\`.` });
    }
  }

  const record = parseReleaseRecord(input.checklist);
  if (!record) {
    out.push({
      id: 'release-record',
      level: 'fail',
      message: 'docs/release-checklist.md: the "Last release record" table is missing or malformed.',
    });
  } else {
    for (const key of ['protocolVersion', 'simVersion', 'feedSchemaVersion'] as const) {
      if (current[key] < record[key]) {
        out.push({
          id: 'release-record',
          level: 'fail',
          message: `${key} ${current[key]} is lower than the last release (${record[key]}): versions never go back.`,
        });
      }
    }
    const coupled: string[] = [];
    if (current.protocolVersion !== record.protocolVersion) {
      coupled.push(`PROTOCOL_VERSION ${record.protocolVersion} -> ${current.protocolVersion}`);
    }
    if (current.contentHash !== record.contentHash) {
      coupled.push(`SIM_CONTENT_HASH ${record.contentHash} -> ${current.contentHash}`);
    }
    if (coupled.length > 0) {
      out.push({
        id: 'coupled-deploy',
        level: 'warn',
        message: `${coupled.join(', ')}: deploy the relay and Vercel together, then update the release record.`,
      });
    } else if (current.simVersion !== record.simVersion) {
      out.push({
        id: 'release-record',
        level: 'warn',
        message: `SIM_VERSION ${record.simVersion} -> ${current.simVersion} without a content-hash change: check SIM_CONTENT_HASH.`,
      });
    }
    if (current.feedSchemaVersion !== record.feedSchemaVersion) {
      out.push({
        id: 'feed-schema',
        level: 'info',
        message: `FEED_SCHEMA_VERSION ${record.feedSchemaVersion} -> ${current.feedSchemaVersion}: check docs/feed-schema.md and an old homepage against the new relay.`,
      });
    }
    if (coupled.length === 0 && current.feedSchemaVersion === record.feedSchemaVersion) {
      out.push({
        id: 'coupled-deploy',
        level: 'info',
        message: 'Protocol and content hash match the last release: the app or the relay may deploy alone.',
      });
    }
  }

  const { asOf, freshDays, today } = input.realCrisis;
  const days = Math.floor((Date.parse(today) - Date.parse(asOf)) / 86_400_000);
  if (days > freshDays || days < 0) {
    out.push({
      id: 'real-crisis-age',
      level: 'warn',
      message: `The real crisis card is as of ${asOf}, ${days < 0 ? 'a day still to come' : `${days} days ago`}: compare src/lib/realCrisis.ts with the news and move REAL_CRISIS_AS_OF.`,
    });
  }

  out.push(...envFindings(input.env, input.production));
  return out;
}
