/**
 * Audio settings defaults: sound starts muted, a saved choice wins, M-toggle flips master, and the
 * "play in background" flag persists. Runs under tsx with a fake window/localStorage.
 */
import assert from "node:assert/strict";

const store = new Map<string, string>();
const g = globalThis as unknown as Record<string, unknown>;
g.window = { addEventListener: () => undefined };
g.localStorage = {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => void store.set(k, v),
  removeItem: (k: string) => void store.delete(k),
};

type SettingsModule = typeof import("../settings");
const SETTINGS_PATH = require.resolve("../settings");
/** A new module instance per scenario (the store caches its first read), like a page reload. */
async function fresh(): Promise<SettingsModule> {
  delete require.cache[SETTINGS_PATH];
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  return require("../settings") as SettingsModule;
}

let passed = 0;
async function check(name: string, fn: () => Promise<void>) {
  await fn();
  passed++;
  console.log(`ok - ${name}`);
}

async function main() {
  await check("first visit: master muted, other buses audible", async () => {
    store.clear();
    const s = await fresh();
    assert.equal(s.DEFAULT_SETTINGS.master.muted, true);
    const cur = s.getAudioSettings();
    assert.equal(cur.master.muted, true);
    assert.equal(cur.music.muted, false);
    assert.equal(s.getPlayInBackground(), false);
  });

  await check("a saved unmute survives a reload", async () => {
    store.clear();
    const a = await fresh();
    assert.equal(a.toggleMasterMute(), false);
    const b = await fresh();
    assert.equal(b.getAudioSettings().master.muted, false);
  });

  await check(
    "a saved entry without a muted flag falls back to the default",
    async () => {
      store.clear();
      store.set("fc:audio:v1", JSON.stringify({ master: { volume: 0.5 } }));
      const s = await fresh();
      assert.equal(s.getAudioSettings().master.muted, true);
      assert.equal(s.getAudioSettings().master.volume, 0.5);
    },
  );

  await check("play in background persists and reset clears it", async () => {
    store.clear();
    const a = await fresh();
    a.setPlayInBackground(true);
    const b = await fresh();
    assert.equal(b.getPlayInBackground(), true);
    b.resetAudioSettings();
    assert.equal(b.getPlayInBackground(), false);
    assert.equal(b.getAudioSettings().master.muted, true);
  });

  await check("reset restores levels but keeps sound on (polish 64: Reset muted everything)", async () => {
    store.clear();
    const s = await fresh();
    s.turnSoundOn();
    s.updateBus("music", { volume: 0.1, muted: true });
    s.updateBus("master", { volume: 0.3 });
    s.resetAudioSettings();
    const cur = s.getAudioSettings();
    assert.equal(cur.master.muted, false);
    assert.equal(cur.master.volume, s.DEFAULT_SETTINGS.master.volume);
    assert.deepEqual(cur.music, s.DEFAULT_SETTINGS.music);
    assert.equal((await fresh()).getAudioSettings().master.muted, false);
  });

  await check("one tap turns sound on (playtest 7: phones had to find Master in the mixer)", async () => {
    store.clear();
    const s = await fresh();
    assert.equal(s.getAudioSettings().master.muted, true, "default stays muted");
    s.turnSoundOn();
    assert.equal(s.getAudioSettings().master.muted, false);
    assert.equal(s.getAudioSettings().master.volume, s.DEFAULT_SETTINGS.master.volume);
    s.updateBus("master", { volume: 0, muted: true });
    s.turnSoundOn();
    assert.ok(s.getAudioSettings().master.volume > 0, "a master dragged to 0 comes back audible");
    s.updateBus("master", { volume: 0.3, muted: true });
    s.turnSoundOn();
    assert.equal(s.getAudioSettings().master.volume, 0.3, "a chosen level is kept");
    const b = await fresh();
    assert.equal(b.getAudioSettings().master.muted, false, "saved");
  });

  await check("M still toggles on sliders / switches but never in a text field", async () => {
    const { isTextEntry } = await import("../textEntry");
    for (const type of ["range", "checkbox", "radio", "button", "submit", "color", "file"]) {
      assert.equal(isTextEntry({ tagName: "INPUT", type }), false, type);
    }
    for (const type of ["text", "search", "email", "number", "password", "url"]) {
      assert.equal(isTextEntry({ tagName: "INPUT", type }), true, type);
    }
    assert.equal(isTextEntry({ tagName: "TEXTAREA" }), true);
    assert.equal(isTextEntry({ tagName: "SELECT" }), true);
    assert.equal(isTextEntry({ tagName: "DIV", isContentEditable: true }), true);
    assert.equal(isTextEntry({ tagName: "BUTTON" }), false);
  });

  await check("M belongs to AudioBinder unless a match controller claims it (playtest 6: /play dead ends)", async () => {
    const { claimMuteKey, muteKeyClaimed } = await import("../muteKey");
    assert.equal(muteKeyClaimed(), false, "no controller: AudioBinder toggles, also on /play/... screens");
    const release = claimMuteKey();
    assert.equal(muteKeyClaimed(), true);
    const again = claimMuteKey();
    release();
    release(); // idempotent
    assert.equal(muteKeyClaimed(), true, "another controller still holds it");
    again();
    assert.equal(muteKeyClaimed(), false);
  });

  await check("letterKey: Latin letters as printed, non-Latin layouts by physical key (polish 38)", async () => {
    const { letterKey } = await import("../muteKey");
    assert.equal(letterKey({ key: "M", code: "KeyM" }), "m");
    assert.equal(letterKey({ key: "q", code: "KeyA" }), "q"); // AZERTY: the printed letter
    assert.equal(letterKey({ key: "ь", code: "KeyM" }), "m"); // Russian layout: the physical key
    assert.equal(letterKey({ key: "ф", code: "KeyA" }), "a");
    assert.equal(letterKey({ key: " ", code: "Space" }), null);
    assert.equal(letterKey({ key: "Escape", code: "Escape" }), null);
    assert.equal(letterKey({ key: "?", code: "Slash" }), null);
    // Polish loop 53: B (Diplomacy) and P (Quick play) use letterKey too; Persian letters are uncased.
    assert.equal(letterKey({ key: "и", code: "KeyB" }), "b"); // Russian: B prints и
    assert.equal(letterKey({ key: "ذ", code: "KeyB" }), "b"); // Persian: B prints ذ
    assert.equal(letterKey({ key: "з", code: "KeyP" }), "p");
    const { readFileSync } = await import("node:fs");
    const canvas = readFileSync(new URL("../../play/[matchId]/GameCanvas.tsx", import.meta.url), "utf8");
    const play = readFileSync(new URL("../../menu/useSteering.ts", import.meta.url), "utf8");
    assert.ok(canvas.includes("letterKey(ev) !== 'b'"), "GameCanvas: B uses letterKey");
    assert.ok(play.includes("letterKey(e) === 'p'"), "the menu: P uses letterKey");
  });

  await check("muted by default: unlock() fetches no music and no menu set until sound is turned on (polish 54)", async () => {
    store.clear();
    const s = await fresh();
    const fetched: string[] = [];
    const node = () => ({
      gain: { value: 1, setTargetAtTime: () => undefined, setValueAtTime: () => undefined, linearRampToValueAtTime: () => undefined, cancelScheduledValues: () => undefined },
      Q: { value: 0 }, threshold: { value: 0 }, knee: { value: 0 }, ratio: { value: 0 }, attack: { value: 0 }, release: { value: 0 },
      playbackRate: { value: 1 }, frequency: { value: 0, setTargetAtTime: () => undefined },
      connect: (to: unknown) => to, disconnect: () => undefined, start: () => undefined, stop: () => undefined,
    });
    class FakeContext {
      state = "suspended";
      currentTime = 0;
      destination = node();
      createDynamicsCompressor = node;
      createGain = node;
      createBiquadFilter = node;
      createWaveShaper = node;
      createBufferSource = node;
      createDelay = node;
      createConvolver = node;
      createStereoPanner = node;
      createAnalyser = node;
      createBuffer = () => ({ copyToChannel: () => undefined });
      sampleRate = 48_000;
      addEventListener() {}
      resume() { this.state = "running"; return Promise.resolve(); }
      suspend() { return Promise.resolve(); }
      decodeAudioData() { return Promise.reject(new Error("no audio in tests")); }
    }
    const prevWindow = g.window;
    g.window = { addEventListener: () => undefined, AudioContext: FakeContext };
    g.document = { visibilityState: "visible", hasFocus: () => true, addEventListener: () => undefined };
    const prevFetch = globalThis.fetch;
    g.fetch = (url: string) => {
      fetched.push(String(url));
      return Promise.resolve({ ok: false });
    };
    try {
      const ENGINE_PATH = require.resolve("../engine");
      delete require.cache[ENGINE_PATH];
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const { getAudio, MENU_PRELOAD } = require("../engine") as typeof import("../engine");
      const audio = getAudio();
      audio.preload(MENU_PRELOAD); // MenuMusic on mount
      audio.setMusicScene("menu");
      audio.unlock(); // first tap
      await new Promise((r) => setTimeout(r, 20));
      audio.playUi("ui_click");
      await new Promise((r) => setTimeout(r, 20));
      assert.equal(audio.running, false, "no sound device is opened for a player who has sound off");
      assert.equal(fetched.length, 0, `nothing fetched while master is muted (no music, no UI set): ${fetched.join(", ")}`);
      s.turnSoundOn();
      await new Promise((r) => setTimeout(r, 20));
      assert.equal(audio.running, true, "the tap that turns sound on opens it");
      assert.ok(fetched.some((u) => u.startsWith("/audio/music/")), "turning sound on starts the menu loop");
      assert.ok(fetched.includes("/audio/sfx/ui_click.mp3"), "and fetches the deferred menu set");
      assert.ok(!fetched.some((u) => u.startsWith("/audio/field/")), "but nothing of the battlefield");
      Object.assign(audio.context!, { state: "closed" });
    } finally {
      g.window = prevWindow;
      delete g.document;
      g.fetch = prevFetch;
    }
  });

  await check("a toast about an event with its own cue adds no notify on top", async () => {
    const { AudioEngine } = await import("../engine");
    const audio = new AudioEngine();
    const played: string[] = [];
    let accept = true;
    audio.playSfx = (id) => (accept ? (played.push(id), true) : false);
    const realNow = performance.now;
    let now = 1000;
    performance.now = () => now;
    try {
      audio.playUi("ui_alliance_broken");
      now += 20;
      audio.playUi("ui_notify");
      audio.playUi("ui_error");
      assert.deepEqual(played.splice(0), ["ui_alliance_broken", "ui_error"], "the notify is held, an error is not");
      now += 400;
      audio.playUi("ui_notify");
      assert.deepEqual(played.splice(0), ["ui_notify"], "a later toast is heard");
      accept = false;
      audio.playUi("ui_unready");
      accept = true;
      audio.playUi("ui_notify");
      assert.deepEqual(played, ["ui_notify"], "a cue that did not start holds nothing");
    } finally {
      performance.now = realNow;
    }
  });

  await check("the announcer lets a short tone finish, and never waits long", async () => {
    const { lineStartS } = await import("../engine");
    assert.ok(lineStartS(10, 10.245) >= 10.245, "he speaks over the error tone");
    assert.ok(lineStartS(10, 12) <= 10.3 && lineStartS(10, 3) < 10.1, "he waits for a siren, or for a tone long over");
  });

  console.log(`audio settings: ${passed} passed`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
