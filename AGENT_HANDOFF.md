# Agent Handoff Notes (2026-02-20, Lane Orchestration Expansion Update)

## Goal
Build a production-ready hybrid desktop app using:
- This repo (`ai-cli-switcher`) for UX and CLI-switching features.
- `openclaw` for architecture/testing/diagnostics patterns.
- `nanoclaw` for simplicity constraints.

User request also requires:
- Keep all major CLIs available.
- Do not treat "build succeeds" as completion; verify thoroughly.
- Keep work in a new folder under `C:\Users\Blake\dev`.

## Important Paths
- Primary app repo (active): `C:\Users\Blake\dev\claw-fusion-desktop`
- Mirror/edit workspace: `C:\Users\Blake\dev\typescript\ai-cli-switcher\fusion-app`
- Legacy/origin repo: `C:\Users\Blake\dev\typescript\ai-cli-switcher`
- Reference repo: `C:\Users\Blake\dev\nanoclaw`
- Reference repo: `C:\Users\Blake\dev\openclaw`
- Path normalization rule:
  - Any historical `fusion-app/<path>` reference maps to `<path>` under `C:\Users\Blake\dev\claw-fusion-desktop`.
- Active app identity (fusion-app package/build metadata):
  - `name`: `claw-fusion-desktop`
  - `productName`: `Claw Fusion Desktop`
  - `appId`: `ai.clawfusion.desktop`

## Chat / Session History Locations
- This Codex conversation is in the active session UI/thread (not in repo files).
- App conversation DB (current app): `C:\Users\<username>\.claw-fusion-desktop\claw-fusion-desktop.db`
- Claude JSONL session files used by app features:
  - `C:\Users\<username>\.claude\projects\**\*.jsonl`
- Relevant code that reads chat/session history:
  - `electron/chat-server.ts`
  - `electron/main.ts`
  - `electron/database/store-compat.ts`
  - `electron/database/db.ts`

## Branch Review Summary (current app)
Branches checked:
- `Windows_overhaul` (current)
- `windows-build`
- `mac-build`
- `ubuntu-build`
- `main`

Best branch for production hardening:
- `mac-build` has strongest cross-platform fixes (platform-aware install commands, shell wrapping, packaging icon config, Linux/mac guardrails, startup/single-instance adjustments).

## Baseline Verification Results (current app)
- `npx tsc --noEmit -p tsconfig.node.json`: PASS
- `npm run test:run`: FAIL (5 tests in `tests/unit/platform.test.ts`)
  - Cause: tests expect `cmd.exe`, implementation now uses `powershell.exe` on Windows.
- `node node_modules/vitest/vitest.mjs run tests/unit/sanitize.test.ts tests/unit/paths.test.ts`: PASS
- `npm audit --json`: FAIL (37 vulns total, 26 high, 0 critical)
  - Major upgrade pressure: `electron`, `electron-builder`, `vite`, `vitest`, transitive packaging deps.

## Reference Comparison Summary
- `openclaw`: best production reference (very large test surface, structured config IO, doctor/onboarding patterns, security policy modules).
- `nanoclaw`: best simplicity reference (small understandable core, low abstraction overhead).

Decision taken:
- Use `openclaw` patterns for architecture quality.
- Use `nanoclaw` as complexity guardrail.
- Implement and validate in `C:\Users\Blake\dev\claw-fusion-desktop`; keep `fusion-app` as a mirror workspace.

## Work In Progress
- Active target folder: `C:\Users\Blake\dev\claw-fusion-desktop`
- Mirror edit target in this repo: `fusion-app/`

### Completed in `fusion-app` so far
1. Package/builder hardening start:
   - Renamed package/app to `claw-fusion-desktop`.
   - Added `npm run doctor` + `npm run test:doctor`.
   - Bumped major deps in `fusion-app/package.json` (`electron`, `electron-builder`, `vite`, `vitest`, `typescript`, etc.).
2. Added doctor subsystem:
   - `fusion-app/scripts/doctor-lib.js`
   - `fusion-app/scripts/doctor.js`
   - `fusion-app/tests/unit/doctor.test.ts`
3. Dev server hardening:
   - `fusion-app/vite.config.ts` now gates LAN bind with `VITE_ALLOW_LAN=1` (default localhost).
4. OpenClaw integration (partial):
   - `fusion-app/electron/platform.ts` added `openclaw` commands/install/detect wiring.
   - `fusion-app/electron/database/db.ts` seeds `openclaw` in CLI registry defaults.
   - `fusion-app/src/global.d.ts` + `fusion-app/src/types/index.ts` updated with `openclaw` type/config/theme.
   - `fusion-app/src/components/ide/ModelDropdown.tsx` includes `openclaw`.
   - `fusion-app/src/components/Logo.tsx` has `openclaw` logo mapping.
5. NanoClaw integration started after user follow-up:
   - `fusion-app/electron/platform.ts` now includes `nanoclaw` command/install/detection scaffolding.
   - `buildCLIConfig()` now returns local repo-based commands for `openclaw` and `nanoclaw`.
6. Lane orchestration core implemented:
   - Added lane prompt generator and defaults:
     - `fusion-app/src/utils/lane-planner.ts`
   - Added lane launch flow in session runtime:
     - `fusion-app/src/contexts/SessionContext.tsx`
   - Behavior:
     - Creates per-lane sessions for chosen CLI.
     - Injects kickoff prompt with ownership/collision guard + handoff file path.
     - Keeps non-Claude sessions from being purged on startup.
7. Lane orchestration UI integrated:
   - New modal:
     - `fusion-app/src/components/LaneOrchestrator.tsx`
   - App wiring + command palette entry:
     - `fusion-app/src/App.tsx`
     - `fusion-app/src/components/CommandPalette.tsx`
   - Team settings jump button:
     - `fusion-app/src/components/TeamModeSettings.tsx`
   - Session UI improvements for mixed CLI lanes:
     - `fusion-app/src/components/Header.tsx` (per-session logo by CLI)
     - `fusion-app/src/components/Footer.tsx` (session dropdown includes non-Claude sessions)
8. Lane test coverage added:
   - `fusion-app/tests/unit/lane-planner.test.ts`
   - `fusion-app/vitest.config.ts` adjusted so `setupFiles` resolves correctly inside `fusion-app`.
9. Regression corrections after multi-lane overlap:
   - Rebuilt `fusion-app/tests/unit/platform.test.ts` to match real shell wrapping behavior and local repo CLIs.
   - Updated `fusion-app/tests/unit/doctor.test.ts` to match expanded doctor checks (toolchain + audit policy).
   - Rebranded user-facing app name from "AI CLI Switcher" to "Claw Fusion Desktop" in:
     - `fusion-app/package.json`
     - `fusion-app/package-lock.json` (top-level names)
     - `fusion-app/src/components/Header.tsx`
     - `fusion-app/index.html`
     - `fusion-app/ide.html`
     - `fusion-app/electron/main.ts`
     - `fusion-app/electron/ideWindow.ts`
     - `fusion-app/electron/chat-server.ts`
     - `fusion-app/src/components/Logo.tsx`

### Requested by user mid-stream
- If `openclaw` is supported as a CLI, `nanoclaw` must be supported too and working.
- Keep `AGENT_HANDOFF.md` updated regularly.

### Remaining high-priority steps
1. Fix tests for platform drift and new CLIs:
   - Update `fusion-app/tests/unit/platform.test.ts` for PowerShell + `/bin/bash|/bin/zsh` behavior.
   - Add expectations for `openclaw` + `nanoclaw`.
2. Security/dependency lane completion:
   - Resolve or document remaining high vulnerabilities (`npm audit`) after upgrades.
3. Install deps and run full verification in `fusion-app`:
   - `npm install`
   - `npm run test:run`
   - `npm run test:doctor`
   - `npx tsc --noEmit -p tsconfig.node.json`
   - `npm run doctor`
   - `npm run build` (or `npm run build:vite` + `npm run build:electron` first)
4. mac icon completion:
   - `fusion-app/package.json` expects `assets/Claw Fusion.icns`; file still needs to be copied/created.
5. After validation, mirror `fusion-app` -> `C:\Users\Blake\dev\claw-fusion-desktop`.

## Parallel Workstream Plan (for multiple agent sessions)
Use separate sessions/agents on separate branches or isolated working copies. Do not overlap files between lanes.

### Lane A: CLI Core (OpenClaw + NanoClaw)
- Scope:
  - Finish CLI registration/defaults in `fusion-app/electron/database/db.ts`.
  - Ensure launch command behavior in `fusion-app/electron/main.ts` works for both new CLIs.
  - Ensure detection/install status logic handles repo-based CLIs.
- Primary files:
  - `fusion-app/electron/database/db.ts`
  - `fusion-app/electron/main.ts`
  - `fusion-app/electron/platform.ts`
- Done criteria:
  - New CLIs appear as installed/enabled appropriately.
  - Session launch works for `openclaw` and `nanoclaw`.

### Lane B: UI + Types Consistency
- Scope:
  - Remove all hardcoded CLI arrays missing `openclaw`/`nanoclaw`.
  - Add themes/logos/settings coverage for both.
  - Ensure session UI clearly shows CLI identity (not Claude-only visuals).
- Primary files:
  - `fusion-app/src/types/index.ts`
  - `fusion-app/src/components/ThemeSettings.tsx`
  - `fusion-app/src/components/TeamModeSettings.tsx`
  - `fusion-app/src/components/ide/ModelDropdown.tsx`
  - `fusion-app/src/components/Logo.tsx`
- Done criteria:
  - Both CLIs visible/selectable anywhere CLI list is rendered.
  - No runtime undefined config access for either CLI.

### Lane C: Test + Verification + Packaging
- Scope:
  - Update failing platform tests for current shell behavior.
  - Add tests for new CLIs.
  - Run full verification matrix and capture evidence.
  - Fix mac icon path asset mismatch.
- Primary files:
  - `fusion-app/tests/unit/platform.test.ts`
  - `fusion-app/tests/unit/doctor.test.ts`
  - `fusion-app/package.json`
  - `fusion-app/assets/Claw Fusion.icns` (add file)
- Done criteria:
  - `npm run test:run` passes.
  - `npm run doctor` produces expected checks.
  - Build commands complete successfully.

### Lane D: Dependency + Security Hardening
- Scope:
  - Upgrade dependency set to supported lines without breaking runtime.
  - Reduce `npm audit` high/critical exposure; document remaining risk.
  - Keep doctor/audit checks aligned with actual release policy.
- Primary files:
  - `fusion-app/package.json`
  - `fusion-app/package-lock.json`
  - `fusion-app/scripts/doctor-lib.js`
  - `fusion-app/scripts/doctor.js`
- Done criteria:
  - No critical advisories; highs mitigated or documented with rationale.
  - App still boots and core smoke checks pass.

### Lane E: Session + Data Reliability
- Scope:
  - Stabilize session persistence across non-Claude CLIs.
  - Verify chat session CRUD/reopen/reconnect behavior.
  - Ensure history/session cleanup logic does not delete valid sessions.
- Primary files:
  - `fusion-app/src/contexts/SessionContext.tsx`
  - `fusion-app/electron/database/store-compat.ts`
  - `fusion-app/electron/main.ts`
  - `fusion-app/tests/unit/*session*`
- Done criteria:
  - Non-Claude sessions persist/reopen correctly.
  - No unintended session deletions on startup.

### Lane F: Lane Orchestrator Feature (A/B/C/D... spawning)
- Scope:
  - Add lane planner with explicit ownership scopes to prevent collisions.
  - Generate per-lane kickoff prompts pointing to `AGENT_HANDOFF.md`.
  - Launch lane sessions for selected CLIs from within app.
- Primary files:
  - `fusion-app/src/utils/lane-planner.ts`
  - `fusion-app/src/components/LaneOrchestrator.tsx`
  - `fusion-app/src/components/CommandPalette.tsx`
  - `fusion-app/src/App.tsx`
  - `fusion-app/src/contexts/SessionContext.tsx`
  - `fusion-app/tests/unit/lane-planner.test.ts`
- Done criteria:
  - User can define Lane A/B/C/D/E/F (or more), assign CLI + scope, and launch.
  - Kickoff prompt includes anti-collision ownership instructions and handoff path.

### Merge Order
1. Lane A
2. Lane E (rebased on A)
3. Lane B (rebased on A+E)
4. Lane F (rebased on A+E+B)
5. Lane D (rebased on A+E+B+F)
6. Lane C (rebased last for final validation)

### Coordination Rules
- Every lane updates this file after major checkpoints.
- Record exact commands + outputs summary under "Commands Already Run (Key)".
- If two lanes touch same file, pause and resolve ownership before editing.
- Lane orchestrator policy: each lane must declare file ownership before coding.

### Files changed in current iteration (new hybrid work)
- `fusion-app/package.json`
- `fusion-app/scripts/doctor-lib.js`
- `fusion-app/scripts/doctor.js`
- `fusion-app/tests/unit/doctor.test.ts`
- `fusion-app/vite.config.ts`
- `fusion-app/vitest.config.ts`
- `fusion-app/electron/platform.ts`
- `fusion-app/electron/database/db.ts`

## Final Sweep Update (2026-02-20, 15:30 local)

### Resolved from final findings
1. Rebrand identity drift fixed in runtime storage/migration paths:
   - `fusion-app/electron/database/db.ts`
   - `fusion-app/electron/database/migrate.ts`
   - `fusion-app/electron/launcher.js`
   - `fusion-app/electron/main.ts`
   - `fusion-app/scripts/query-local-llm.js`
2. Lane orchestration upgraded for multi-agent non-collision operation:
   - Explicit `agentSlot` assignment per lane
   - `supervisorOnly` lanes and continuous handoff monitoring toggle
   - Auto-slot assignment helper and slot summary preview in UI
   - Co-supervisor policy embedded for Claude + Codex joint planning/challenge workflow
   - Files:
     - `fusion-app/src/utils/lane-planner.ts`
     - `fusion-app/src/components/LaneOrchestrator.tsx`
     - `fusion-app/tests/unit/lane-planner.test.ts`
3. Debug/noise issue fixed:
   - Removed bypass-mode debug command echo from terminal UX:
     - `fusion-app/src/contexts/SessionContext.tsx`
4. Long-running supervisor automation added:
   - `fusion-app/scripts/supervisor-loop.js`
   - Supports:
     - interval monitoring (`--interval`)
     - cron-triggered sweeps (`--cron "*/5 * * * *"`)
     - Telegram notifications (`--telegram-token`, `--telegram-chat-id`)
   - npm scripts:
     - `npm run supervisor:watch`
     - `npm run supervisor:once`
5. Release artifact gap closed:
   - `npm run dist:win` produced:
     - `fusion-app/release/Claw Fusion Desktop 1.0.0.exe`
     - `fusion-app/release/win-unpacked/Claw Fusion Desktop.exe`

### Security status (current)
- `npm audit --json` currently: `high=19`, `moderate=4`, `critical=0`
- Upstream chain is primarily `electron-builder` transitive packaging deps.
- Documentation + evidence added:
  - `fusion-app/audit-report.json`
  - `fusion-app/SECURITY_AUDIT.md`
- Doctor gate updated and passing with documented mitigation path.

### Verification evidence (latest pass)
- `npm run test:run -- --config vitest.config.ts` -> PASS (10 files, 243 tests)
- `npm run test:doctor` -> PASS
- `npx tsc --noEmit -p tsconfig.node.json` -> PASS
- `npm run doctor` -> PASS
- `npm run build:vite` -> PASS
- `npm run dist:win` -> PASS

### Lane ownership update (recommended)
- Lane A (Claude): co-supervisor, final coordination + acceptance checks
- Lane B (Codex): co-supervisor, challenge/validation + delegation quality
- Lane C (Gemini): runtime/electron implementation ownership
- Lane D (OpenClaw): UI/state/component ownership
- Lane E (NanoClaw): tests/verification/release evidence ownership
- Lane F (optional): security/dependency follow-up and mitigation tracking

### Primary workspace note
- Sync target remains: `C:\Users\Blake\dev\claw-fusion-desktop`
- Latest sync completed from:
  - `C:\Users\Blake\dev\typescript\ai-cli-switcher\fusion-app`
- `fusion-app/src/global.d.ts`
- `fusion-app/src/types/index.ts`
- `fusion-app/src/components/Logo.tsx`
- `fusion-app/src/components/ide/ModelDropdown.tsx`
- `fusion-app/src/contexts/SessionContext.tsx`
- `fusion-app/src/components/LaneOrchestrator.tsx`
- `fusion-app/src/components/CommandPalette.tsx`
- `fusion-app/src/App.tsx`
- `fusion-app/src/components/TeamModeSettings.tsx`
- `fusion-app/src/components/Header.tsx`
- `fusion-app/src/components/Footer.tsx`
- `fusion-app/src/utils/lane-planner.ts`
- `fusion-app/tests/unit/lane-planner.test.ts`

## Commands Already Run (Key)
- `git branch -a`
- `git diff --name-status main..windows-build`
- `git diff --name-status main..mac-build`
- `git diff --name-status main..ubuntu-build`
- `npm run test:run` (with escalation)
- `node node_modules/vitest/vitest.mjs run tests/unit/sanitize.test.ts tests/unit/paths.test.ts`
- `npx tsc --noEmit -p tsconfig.node.json`
- `npm audit --json`
- Clones:
  - `git clone https://github.com/qwibitai/nanoclaw.git`
  - `git clone https://github.com/openclaw/openclaw.git`
- Hybrid scaffolding:
  - Copied source into `fusion-app/`
  - Copied source into `C:\Users\Blake\dev\claw-fusion-desktop`
- New validation run (`fusion-app`):
  - `npx tsc --noEmit -p tsconfig.node.json` -> PASS
  - `npm run build:vite` -> PASS
  - `npm run test:run -- tests/unit/lane-planner.test.ts tests/unit/doctor.test.ts` -> PASS (10 tests)
  - `npm run test:run` -> FAIL initially in `tests/unit/platform.test.ts` due shell expectation drift
  - `npm run test:run -- tests/unit/platform.test.ts` -> PASS after test rewrite
  - `npm run test:run` -> PASS (10 files, 240 tests) after platform + doctor test corrections
  - `npx tsc -b` -> PASS

## Notes for Next Agent Session
- Do not overwrite user’s uncommitted changes in current branch files:
  - `electron/chat-server.ts`
  - `electron/database/db.ts`
  - `electron/database/store-compat.ts`
  - `electron/main.ts`
  - `electron/preload.ts`
- Continue implementation from `fusion-app` to avoid disturbing live branch.
- After major edits, run tests/build from `fusion-app` working dir, then mirror to external folder.
- Keep this handoff file synced to:
  - `AGENT_HANDOFF.md` (root)
  - `fusion-app/AGENT_HANDOFF.md`
  - `C:\Users\Blake\dev\claw-fusion-desktop\AGENT_HANDOFF.md`
