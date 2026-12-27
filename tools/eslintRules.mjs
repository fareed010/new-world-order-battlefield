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

const plugin = { rules: { "known-entities": knownEntities } };
export default plugin;
