import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";
import frontline from "./tools/eslintRules.mjs";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  {
    // Polish loop 64: ARIA does not allow a name on a generic element, and screen readers drop it
    // (a MatchCard's seat count, a RoomCodeChip's spelled-out code).
    files: ["**/*.tsx"],
    rules: {
      "no-restricted-syntax": [
        "error",
        {
          selector:
            "JSXOpeningElement[name.name=/^(div|span|p)$/]:has(> JSXAttribute[name.name='aria-label']):not(:has(> JSXAttribute[name.name='role']))",
          message: "aria-label is ignored on a generic element: use sr-only text or add a role",
        },
        {
          // Loop 189: 'Invite only' was announced as 'List in Matches', and voice control could not press what is written.
          selector: "JSXOpeningElement:has(> JSXAttribute[name.name='role'][value.value='switch']) > JSXAttribute[name.name='aria-label']",
          message: "a switch is called by the words on it: write its name there, and the state beside it in <span aria-hidden>",
        },
        {
          // Polish loop 66: a switch named by state text that flips with it ('Public' / 'Invite only',
          // 'On' / 'Off') reads wrong ("Invite only, switch, off" for a private room).
          selector:
            "JSXElement:has(> JSXOpeningElement:has(> JSXAttribute[name.name='role'][value.value='switch'])) > JSXExpressionContainer > ConditionalExpression",
          message: "a switch's name must not change with its state: write fixed words on it and wrap the state word in <span aria-hidden>",
        },
        {
          selector:
            "JSXElement:has(> JSXOpeningElement:has(> JSXAttribute[name.name='role'][value.value='switch'])) > JSXText[value=/^\\s*(On|Off|Public|Invite only)\\s*$/i]",
          message: "a switch's name must not contain its state word: write fixed words on it and wrap the state word in <span aria-hidden>",
        },
      ],
    },
  },
  {
    // A seat of a running World Crisis changes hands: votes, budgets and slow lines of the one before met the newcomer (d139a36, a282f8e).
    files: ["server/relay.ts"],
    rules: {
      "no-restricted-syntax": [
        "error",
        {
          selector:
            "TSInterfaceDeclaration[id.name='Room'] TSTypeReference[typeName.name=/^(Map|Set|ReadonlyMap|ReadonlySet)$/][typeArguments.params.0.typeName.name='PlayerId']:not(TSTypeReference[typeName.name=/^PersonMaps?$/] > TSTypeParameterInstantiation > *)",
          message:
            "What is known about the person on a seat must be forgotten when somebody else takes it: use PersonMap / PersonSet / PersonMaps, made by room.book (server/seatBook.ts). About the seat itself: SeatMap / SeatSet; about a nation: NationSet.",
        },
      ],
    },
  },
  {
    // What the fog hides. The reads that were there before the rule are counted in eslint-suppressions.json: the count may only fall
    // (after taking some out: `npx eslint --prune-suppressions`).
    files: ["src/app/play/**/*.ts", "src/app/play/**/*.tsx", "src/engine/ai/**/*.ts"],
    ignores: ["**/__checks__/**", "src/app/play/[[]matchId]/game/known.ts"],
    plugins: { frontline },
    rules: { "frontline/known-entities": "error" },
  },
  {
    // What a weapon does to this target, not to targets in general.
    files: ["src/app/**/*.ts", "src/app/**/*.tsx", "src/lib/**/*.ts", "src/engine/**/*.ts", "server/**/*.ts"],
    ignores: ["**/__checks__/**"],
    plugins: { frontline },
    rules: { "frontline/weapon-tables": "error" },
  },
  {
    // Picture, aim, bar and sound of one aircraft are at one height, also while it lands (loop 284).
    files: ["src/app/**/*.ts", "src/app/**/*.tsx"],
    ignores: ["**/__checks__/**", "src/app/play/[[]matchId]/game3d/drawnAt.ts"],
    plugins: { frontline },
    rules: { "frontline/flight-height": "error" },
  },
  {
    // One thing has one name in everything a player reads.
    files: ["src/app/**/*.ts", "src/app/**/*.tsx", "src/lib/**/*.ts", "src/config/**/*.ts", "server/**/*.ts"],
    ignores: ["**/__checks__/**", "src/app/dev3d/**"],
    plugins: { frontline },
    rules: { "frontline/player-words": "error" },
  },
  {
    // One set of rules for every new battle. The menu's picture is a match that nobody plays; World Crisis has rules of its own.
    files: ["src/**/*.ts", "src/**/*.tsx", "server/**/*.ts", "scripts/**/*.ts"],
    ignores: ["**/__checks__/**", "src/app/menu/scene/cast.ts", "src/config/theatre/match.ts"],
    plugins: { frontline },
    rules: { "frontline/new-battle": "error" },
  },
  {
    files: ["src/engine/__checks__/balance.ts", "src/app/play/[[]matchId]/game/__checks__/standIn.ts"],
    plugins: { frontline },
    rules: { "frontline/new-battle": "error" },
  },
  {
    // The simulation: the same on every machine, and nothing of the page in it (CLAUDE.md, rules 1, 3 and 4).
    files: ["src/engine/**/*.ts", "src/shared/**/*.ts", "src/config/**/*.ts"],
    ignores: ["**/__checks__/**"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            { regex: "^(react|react-dom|next|three)($|/)", message: "The simulation runs without a page: pass plain data in, and draw in src/app." },
            { regex: "^@/(app|lib)/|^(\\.\\./)+(app|lib|server)/", message: "src/engine, src/shared and src/config are below the app: move what both need into src/shared or src/config." },
          ],
        },
      ],
      "no-restricted-properties": [
        "error",
        { object: "Math", property: "random", message: "Desyncs players: use Mulberry32 (src/engine/prng.ts) with the match seed." },
      ],
    },
  },
  {
    files: ["src/engine/**/*.ts"],
    ignores: ["**/__checks__/**"],
    rules: {
      "no-restricted-properties": [
        "error",
        { object: "Math", property: "random", message: "Desyncs players: use Mulberry32 (src/engine/prng.ts) with the match seed." },
        ...["sin", "cos", "tan", "asin", "acos", "atan", "atan2", "sinh", "cosh", "tanh", "exp", "expm1", "log", "log2", "log10", "log1p", "pow", "cbrt", "hypot"].map((property) => ({
          object: "Math",
          property,
          message: "Browsers round this differently, which desyncs players: use integers and src/engine/math.ts, or the table in src/engine/drive.ts.",
        })),
      ],
      "no-restricted-globals": [
        "error",
        ...["Date", "performance", "window", "document", "navigator", "localStorage", "setTimeout", "setInterval", "requestAnimationFrame", "crypto", "Intl"].map((name) => ({
          name,
          message: "The simulation knows only its ticks and its seed: use state.tick, or do it in src/app.",
        })),
      ],
      "no-restricted-syntax": [
        "error",
        {
          selector: "BinaryExpression[operator=/^[!=]==?$/]:has(> Literal[value=/^[a-z_]+$/]):matches([left.name='countryId'], [right.name='countryId'], [left.property.name='countryId'], [right.property.name='countryId'])",
          message: "No nation by name in the simulation: give it a trait or a unit in src/config/countries.ts and read that.",
        },
        { selector: "SwitchStatement[discriminant.name='countryId'], SwitchStatement[discriminant.property.name='countryId']", message: "No nation by name in the simulation: give it a trait in src/config/countries.ts and read that." },
        { selector: "CallExpression[callee.property.name='localeCompare']", message: "Sorts differently by language, which desyncs players: compare with < and >." },
      ],
    },
  },
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    // Worktrees of agents: whole copies of the repository, with throwaway scripts.
    ".claude/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
  ]),
]);

export default eslintConfig;
