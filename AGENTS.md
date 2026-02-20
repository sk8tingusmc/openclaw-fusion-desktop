---

# Repository Guidelines

## Project Structure & Module Organization
`src/` contains the React renderer (UI components, contexts, types, styles, and IDE window UI).  
`electron/` contains the Electron main/preload processes, platform logic, health/session services, SQLite helpers, and shared utilities.  
`tests/unit/` holds Vitest unit tests, with shared setup in `tests/setup.ts`.  
`scripts/` includes local utility scripts (preflight, platform-specific install helpers).  
Build outputs are `dist/`, `dist-electron/`, and packaged artifacts in `release/` (do not edit these directly).

## Build, Test, and Development Commands
- `npm run dev` (or `npm run start`): run Vite + Electron launcher for local development.
- `npm run build`: type-check, build renderer, then package with Electron Builder.
- `npm run build:vite`: build renderer assets only.
- `npm run electron:build`: build renderer then package desktop app.
- `npm run preview`: preview Vite production bundle locally.
- `npm run test`: run Vitest in watch mode.
- `npm run test:run`: run tests once (CI-style).
- `npm run test:coverage`: run tests with V8 coverage.

## Current Priorities (Next Steps)
1. Dependency security upgrades.
Current baseline in `package.json`:
- `electron@^28.0.0`
- `electron-builder@^24.9.0`
- `electron-rebuild@^3.2.9`
- `vite@^5.0.0`
- `vitest@^2.1.9`
Done when:
- Versions are moved to currently supported release lines.
- `npm audit` reports no High/Critical advisories, or any remaining advisory is documented with mitigation in the PR.
- App launch + targeted tests still pass after the upgrade.

2. macOS packaging and distribution readiness.
Current gaps:
- `package.json` includes `build.win` only (no `build.mac`).
- `assets/` has no `.icns` icon for mac packaging.
- No explicit signing/notarization release configuration is documented.
Done when:
- `package.json` includes `build.mac` with targets (at minimum `dmg` and `zip`) and mac icon mapping.
- A production `.icns` app icon is added and used for mac artifacts.
- mac release signing/notarization prerequisites are documented (for example `APPLE_ID`, `APPLE_APP_SPECIFIC_PASSWORD`, `APPLE_TEAM_ID`, plus signing certificate variables).
- Packaged app is validated on macOS (startup, tray icon, CLI detection, terminal spawn, settings persistence).
- Native modules are verified in packaged mac builds (`better-sqlite3` and `@lydell/node-pty`) on both Apple Silicon and Intel outputs (or universal build).

3. Dev server exposure hardening.
Current `vite.config.ts` binds to `0.0.0.0` whenever `WSL_DISTRO_NAME` is set.
Done when:
- LAN binding is gated behind an explicit env flag (for example `VITE_ALLOW_LAN=1`).
- Default behavior remains localhost-only, including from WSL.

4. Verification before merge.
Run:
- `node node_modules/vitest/vitest.mjs run tests/unit/sanitize.test.ts tests/unit/paths.test.ts`
- `npx tsc --noEmit -p tsconfig.node.json`
- `npm audit`
- mac build verification on a mac runner:
  - `npm ci`
  - `npm run build`
  - confirm `release/` contains expected mac artifacts (`.dmg` and `.zip`)
- Full app smoke test on Windows, RHEL, and macOS.
Document pass/fail status for each item in the PR notes.

5. Production build readiness (all platforms).
Current gaps:
- No single release checklist is documented for artifact validation.
- Signing/notarization prerequisites for mac releases are not yet documented as a release runbook.
Done when:
- Build documentation and scripts stay aligned (`npm run build`, `npm run dist`, `npm run dist:mac`, `npm run dist:win`).
- Release checklist includes artifact integrity + startup verification from packaged binaries (not just dev mode).
- PR includes artifact names/paths and platform smoke-test evidence.

## Coding Style & Naming Conventions
Use TypeScript with strict typing (`strict`, `noUnusedLocals`, `noUnusedParameters` are enabled).  
Follow existing style: 2-space indentation, single quotes, semicolons, and concise comments only where logic is non-obvious.  
Naming patterns:
- React components and classes: `PascalCase` (for example `ThemeSettings.tsx`).
- Functions, variables, hooks: `camelCase`.
- Test files: `*.test.ts` or `*.test.tsx`.

Use `@` alias for renderer imports from `src` when it improves readability.

## Testing Guidelines
Framework: Vitest + jsdom + Testing Library.  
Place tests under `tests/unit/` and mirror module intent (for example `sanitize.test.ts` for `electron/utils/sanitize.ts`).  
Prefer behavior-focused `describe`/`it` blocks and include edge cases for IPC validation, sanitization, and platform-specific logic.  
Run `npm run test:run` before opening a PR; use `npm run test:coverage` when changing core logic.

## Commit & Pull Request Guidelines
Recent history favors short, imperative, sentence-case commit subjects (for example `Add IDE window...`, `Fix production build...`).  
Keep commits focused and scoped to one logical change.

PRs should include:
- What changed and why.
- Linked issue/task (if available).
- Test evidence (`npm run test:run` and/or coverage notes).
- Screenshots or short clips for UI changes in `src/` or Electron windows.
