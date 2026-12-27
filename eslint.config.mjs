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
          // Polish loop 66: a switch named by state text that flips with it ('Public' / 'Invite only',
          // 'On' / 'Off') reads wrong ("Invite only, switch, off" for a private room).
          selector:
            "JSXElement:has(> JSXOpeningElement:has(> JSXAttribute[name.name='role'][value.value='switch'])) > JSXExpressionContainer > ConditionalExpression",
          message: "a switch's name must not change with its state: give it a fixed aria-label and wrap the state word in <span aria-hidden>",
        },
        {
          selector:
            "JSXElement:has(> JSXOpeningElement:has(> JSXAttribute[name.name='role'][value.value='switch'])) > JSXText[value=/^\\s*(On|Off|Public|Invite only)\\s*$/i]",
          message: "a switch's name must not contain its state word: give it a fixed aria-label and wrap the state word in <span aria-hidden>",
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
