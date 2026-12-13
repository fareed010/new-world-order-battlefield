# Project Overview

A web-based multiplayer Real-Time Strategy (RTS) game inspired by Command & Conquer, featuring a pre-game country selection system that modifies tech trees, passive bonuses, and unique units.

# Tech Stack & Deployment Architecture

- **Frontend & UI:** Next.js (App Router), TypeScript, Tailwind CSS. Hosted on Vercel.
- **Game Rendering:** HTML5 Canvas (2D Isometric via PixiJS or 2D Canvas API). Must be dynamically imported with `{ ssr: false }`.
- **Multiplayer Relay Server:** Standalone Node.js WebSocket server (`ws`) in `/server` (deployed separately from Vercel on Fly.io/Railway).
- **Networking Model:** Deterministic Lockstep. Clients only transmit player commands (e.g., `MOVE`, `BUILD`, `ATTACK`) stamped with a simulation tick, never raw unit coordinates.

# Strict Architectural Rules

1. **Decouple Engine from React:** Everything inside `/src/engine` MUST be pure TypeScript. NEVER import `react` or Next.js modules inside `/src/engine`.
2. **No Game Loop in React State:** NEVER store unit positions, health, or tick counters in `useState` or `useReducer`. React is strictly for the pre-game lobby, country selection UI, and throttled HUD overlays (e.g., updating cash/power every 250ms).
3. **Deterministic Math Only:** Inside `/src/engine`, never use `Math.random()` or native floating-point physics that can desync across browsers. Use a seeded PRNG (e.g., Mulberry32) initialized with the match seed, and use integer/fixed-point grid coordinates.
4. **Data-Driven Countries:** Country stats, unique units, and passive modifiers must live in `/src/config/countries.ts`. Never hardcode country names in `if/else` statements inside the simulation loop.

# Directory Structure

- `/src/app` - Next.js pages (`/lobby`, `/play/[matchId]`) and HUD components.
- `/src/engine` - Pure TS deterministic simulation, pathfinding, and command queue.
- `/src/config` - Country definitions, unit stats, and building blueprints.
- `/src/shared` - Shared TypeScript interfaces for WebSocket command payloads (used by both frontend and `/server`).
- `/server` - Standalone Node.js WebSocket server for room matchmaking, country locking, and tick synchronization.

# Commands

- `npm run dev` - Starts Next.js frontend
- `npm run server` - Starts standalone WebSocket server (via `tsx watch server/index.ts`)
- `npm run typecheck` - Run `tsc --noEmit` across both frontend and server before finishing any task.
