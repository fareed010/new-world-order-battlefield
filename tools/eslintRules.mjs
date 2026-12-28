/** Rules of this repository that ESLint has no rule for. Each names what to use instead, and the mistakes it comes from. */

/** `sim.state.entities`, `state.entities`, `st.entities`, and `const { entities } = sim.state`. */
const isState = (node) => (node.type === 'Identifier' ? /^(st|state)$/.test(node.name) : node.type === 'MemberExpression' && node.property.name === 'state');

/** Fog: the placement ghost named hidden terrain and enemies (loop 45), and the computer aimed at buildings it had not seen (loops 18 and 66). */
const knownEntities = {
  meta: {
    type: 'problem',
    schema: [],
    messages: {
      raw: 'state.entities holds what the fog hides too. Use ownEntities or seenEntities (src/app/play/[matchId]/game/known.ts); in src/engine/ai `own` of cabinet/field.ts, `seenStructures`, or `view.contacts`.',
    },
  },
  create: (context) => ({
    MemberExpression(node) {
      if (node.property.name === 'entities' && isState(node.object)) context.report({ node, messageId: 'raw' });
    },
    VariableDeclarator(node) {
      if (node.id.type === 'ObjectPattern' && node.init && isState(node.init) && node.id.properties.some((p) => p.key?.name === 'entities')) context.report({ node, messageId: 'raw' });
    },
  }),
};

/** What a player reads. One battle was called skirmish, match, battle and custom battle, sometimes on one screen; HQ was the server, the start page and a base. */
const WORDS = [
  { wrong: /\bskirmish(es)?\b/i, use: "'battle' (or 'custom battle' for the page where one is set up)" },
  { wrong: /\b(a|the|this|that|your|every|quick|online|leave|running) match(es)?\b(?! (the|this|your|its|of)\b)|^\s*match(es)? (over|is|was|already|not|length|chat)\b|^Matches$/i, use: "'battle'" },
  { wrong: /\bquick (battle|match)\b/i, use: "QUICK_BATTLE (at once, against the AI) or FIND_PLAYERS (online) of src/config/playNames.ts" },
  // Loop 276: tips, plans and warnings went on naming the weapons that nobody has any more.
  {
    wrong: /\b(Volna|Zagros (Rocket )?Batter(y|ies)|Talon VTOLs?|Jade Guards?|Highland Rangers?|Orbital Lance|Rally Call|Tempest Salvo|Northern Bombardment|Plateau Dust Front|Rocket Troopers?|Recon Bugg(y|ies)|Heavy Tanks?|Gunboats?)\b/,
    use: "the name in the nation's own tree (playedTree, techTree.units[id].name), or its role ('missile troops', 'main tank', 'patrol boat')",
    // Where the common weapons are written down: World Crisis, partners and battles from before have them.
    not: /src\/config\/(countries|units)\.ts$/,
  },
  { wrong: /(?<!enemy |· )\bHQ\b/i, use: "'the game server' for the relay and 'main menu' for the start page (HQ is a base, as in 'enemy HQ')" },
];
/** An address, a class, a key or a name in the code, not words: it has no space and no capital first. */
const isCode = (text) => !/\s/.test(text.trim()) && !/^\s*[A-Z][a-z]/.test(text);

const playerWords = {
  meta: { type: "problem", schema: [], messages: { word: "A player reads this: say {{use}}, not '{{found}}'." } },
  create(context) {
    /** `'skirmish'` alone is a mode in the code, unless it is put into a sentence: `Ends this ${war ? 'war' : 'skirmish'}`. */
    const inSentence = (node) => {
      let at = node.parent;
      while (at?.type === "ConditionalExpression" || at?.type === "LogicalExpression") at = at.parent;
      return at?.type === "TemplateLiteral" && at.quasis.some((q) => /\s/.test(q.value.cooked ?? ""));
    };
    const read = (node, text) => {
      if (isCode(text) && !inSentence(node)) return;
      // The one place where the name is written out.
      if (node.parent.type === "VariableDeclarator" && node.parent.id.name === "QUICK_BATTLE") return;
      for (const { wrong, use, not } of WORDS) {
        if (not?.test(context.filename)) continue;
        const found = wrong.exec(text)?.[0].trim();
        if (found) context.report({ node, messageId: "word", data: { use, found } });
      }
    };
    return {
      JSXText: (node) => read(node, node.value),
      Literal: (node) => typeof node.value === "string" && node.parent.type !== "ImportDeclaration" && read(node, node.value),
      TemplateElement: (node) => read(node, node.value.cooked ?? ""),
    };
  },
};

/** The tables of World Crisis have a `rangeTiles` too, and one range for everything they hit. */
const isOwnTable = (node) => (node.type === "Identifier" ? /^(LONG_GUNS|spec)$/.test(node.name) : node.type === "MemberExpression" && (node.property.name === "spec" || /^(FLIGHTS|BATTERIES)$/.test(node.object.name)));
const RANGES = /^(rangeTiles|rangeVs|aimedRangeTiles)$/;

/** A Starstreak reaches 8 tiles at a helicopter and 5 at a tank, a HESH shell breaks walls: rangeTiles and WARHEAD_VS know nothing of the target. */
const weaponTables = {
  meta: {
    type: "problem",
    schema: [],
    messages: {
      range: "{{name}} is not how far a weapon reaches at a given target. Use reachTo(weapon, target); without a target, plainReach, farthestReach, farthestAimed or reachToBuildings (src/config/reach.ts).",
      layer: "The layer alone does not say what a weapon can hit: a drone flies in the air and only drone guns reach it. Use mayHit(weapon, target) (src/config/reach.ts).",
      percent: "A weapon may have percentages of its own (WeaponDefinition.vs). Use vsPct(weapon, armourClass) (src/config/units.ts).",
    },
  },
  create: (context) => ({
    MemberExpression(node) {
      const name = node.computed ? node.property.value : node.property.name;
      if (RANGES.test(name) && !isOwnTable(node.object)) context.report({ node, messageId: "range", data: { name } });
    },
    "ObjectPattern > Property"(node) {
      const name = node.key.name ?? node.key.value;
      if (RANGES.test(name)) context.report({ node, messageId: "range", data: { name } });
    },
    // targets.includes(x.layer)
    CallExpression({ callee, arguments: [what], ...node }) {
      if (callee.type === "MemberExpression" && callee.property.name === "includes" && callee.object.property?.name === "targets" && what?.type === "MemberExpression" && what.property.name === "layer") context.report({ loc: node.loc, messageId: "layer" });
    },
    ImportSpecifier(node) {
      if (node.imported.name === "WARHEAD_VS") context.report({ node, messageId: "percent" });
    },
  }),
};

/** `e.layer === 'air'`, or a flag of that name, alone or beside other conditions. */
const asksForAir = (node) =>
  node.type === "LogicalExpression"
    ? asksForAir(node.left) || asksForAir(node.right)
    : node.type === "BinaryExpression"
      ? /^===?$/.test(node.operator) && [node.left, node.right].some((n) => n.value === "air") && [node.left, node.right].some((n) => (n.type === "ChainExpression" ? n.expression : n).property?.name === "layer")
      : (node.name ?? node.property?.name) === "air";
/** A number of one's own, or a constant that is named as a height, anywhere in a sum. */
const statesHeight = (node) =>
  node.type === "BinaryExpression" ? statesHeight(node.left) || statesHeight(node.right) : node.type === "Literal" ? typeof node.value === "number" && node.value !== 0 : node.type === "Identifier" && /(^|_)(UP|HEIGHT|OFFSET|ALTITUDE|HIGH)(_|$)/.test(node.name);

/** The height of aircraft was written down in twelve files: guns pointed, and sounds came from, 1.6 tiles over a helicopter that stood on the ground (loop 284). */
const flightHeight = {
  meta: {
    type: "problem",
    schema: [],
    messages: {
      copy: "How high something flies is known in one place: ask drawnAt(view, e, alpha, out).up, in a 3D module bodyAt(units, e, alpha, groundAt, out).y, without a picture flightUp(e), and flatUp(tiles) for pixels in 2D (src/app/play/[matchId]/game3d/drawnAt.ts).",
    },
  },
  create: (context) => ({
    ConditionalExpression(node) {
      if (asksForAir(node.test) && statesHeight(node.consequent)) context.report({ node, messageId: "copy" });
    },
    "IfStatement AssignmentExpression[operator=/^[-+]=$/]"(node) {
      const at = node.parent.type === "ExpressionStatement" && node.parent.parent.type === "BlockStatement" ? node.parent.parent.parent : node.parent.parent;
      if (at.type === "IfStatement" && asksForAir(at.test) && node.left.property?.name === "y" && statesHeight(node.right)) context.report({ node, messageId: "copy" });
    },
    VariableDeclarator(node) {
      if (/^(AIR|AIRCRAFT|FLY|FLIGHT|CRUISE)_(UP|HEIGHT|OFFSET|ALTITUDE|HIGH)(_|$)/.test(node.id.name ?? "") && node.init && statesHeight(node.init)) context.report({ node, messageId: "copy" });
    },
  }),
};

/** Quick battles, online rooms, the dev page and the measuring tools each wrote the rules of a new battle down for themselves: ten lines in five files (loop 276). */
const newBattle = {
  meta: {
    type: "problem",
    schema: [],
    messages: { own: "This makes the config of a battle: spread ...NEW_BATTLE (src/config/countries.ts), so that it is played by the same rules as every other. What differs comes after it." },
  },
  create: (context) => ({
    ObjectExpression(node) {
      const has = (name) => node.properties.some((p) => p.type === "Property" && (p.key.name ?? p.key.value) === name);
      if (has("mapId") && has("players") && (has("matchSeed") || has("seats")) && !node.properties.some((p) => p.type === "SpreadElement" && p.argument.name === "NEW_BATTLE")) context.report({ node, messageId: "own" });
    },
  }),
};

const plugin = { rules: { "new-battle": newBattle, "flight-height": flightHeight, "weapon-tables": weaponTables, "known-entities": knownEntities, "player-words": playerWords } };
export default plugin;
