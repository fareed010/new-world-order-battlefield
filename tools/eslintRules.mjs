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
      for (const { wrong, use } of WORDS) {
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

const plugin = { rules: { "known-entities": knownEntities, "player-words": playerWords } };
export default plugin;
