# Windows Build Overhaul 2026

**Target Platform:** Windows (Electron 28, native Windows build)
**Status:** Planning Phase
**Last Updated:** 2026-02-19

---

## Vision

Transform AI CLI Switcher into a Claude-first multi-session terminal with intelligent team mode capabilities. Maintain current UI/UX layout with minimal visual changes while fundamentally restructuring the tab system and CLI management model.

---

## Key Changes

### 1. Splash Screen Removal
- **Remove:** Electron splash screen on app startup
- **Replace with:** Fast app launch directly to main window
- **Benefit:** Cleaner startup UX, faster perceived performance

### 2. Tab System Overhaul
- **Current Model:** Pre-defined tabs for each CLI (Claude, Gemini, Codex, Copilot, Qwen, LLM)
- **New Model:**
  - Only Claude tab by default
  - **+** button creates new Claude sessions (not new CLI tabs)
  - Unlimited sessions, all Claude-based
  - Switch between sessions via tab bar (same behavior, different implementation)
  - Team mode still active: one session can be "supervisor" consulting other Claude sessions

**Rationale:** Simplifies tab architecture, reduces UI complexity, allows power users to run parallel conversations

### 3. CLI Installation & Management
- **On First Launch:**
  - Auto-install all CLIs (Claude, Gemini, Codex, Copilot, Qwen, Local LLM/Ollama)
  - Skip: OpenClaw (explicitly excluded)
  - Download all binaries to `~/.ai-cli-switcher/bin/`

- **During Runtime:**
  - Background installation/update capability
  - Users can trigger CLI updates from settings
  - Installation progress shown non-intrusively

- **Access:** All CLIs remain available as CLI tools within Claude context transfer, but tab system is Claude-only by default

### 4. Dashboard Redesign
- **Feature:** Keep the open dashboard button (maintain existing UX)
- **Purpose:** Shift from GPU stats panel to Claude-native chat dashboard
- **Implementation:**
  - Web UI powered by Claude's official chat interface (or custom chat wrapper)
  - Match app theme colors to main app (GitHub-dark with hex tokens)
  - Responsive design for slide-out panel
  - Real-time conversation sync with terminal session

- **Color Theming:**
  - Match existing app hex palette
  - Background: `#0d1117`, Surface: `#161b22`, Text: `#e6edf3`
  - Ensure dashboard respects dark theme throughout

### 5. Feature Adoption from OpenClaw
- **Keep:** Open dashboard button (UI pattern)
- **Adopt:** Dashboard-based conversation interface
- **Benefit:** Unified experience between CLI and web UI

### 6. Feature Adoption from NanoClaw
- **Research Completed:** NanoClaw is a lightweight Claude assistant with:
  - **Container-Isolated Security:** Filesystem isolation for safe execution
  - **Agent Swarms:** Teams of specialized agents working collaboratively
  - **Scheduled Tasks:** Built-in task scheduler (recurring jobs, automation)
  - **AI-Native Setup:** Managed primarily through AI interaction
  - **Skills-Based Extensibility:** `/add-capability` commands extend functionality
  - **Offline Operation:** No cloud check-ins, all local processing

- **Potential Adoptions for Windows Build:**
  - [ ] Agent swarms model for team mode enhancement
  - [ ] Skills-based CLI installation system
  - [ ] Scheduled background tasks for CLI updates
  - [ ] Container isolation for safer CLI sandboxing

### 7. Grok 4.20 Multi-Agent Inspiration
- **Grok 4.20 Features:**
  - **4-Agent System:** Specialized agents (Coordinator, Research, Math/Coding, Creative) collaborate in real-time
  - **Internal Verification:** Agents iterate and correct each other before output
  - **Live Reasoning:** Users see agents thinking step-by-step
  - **Team Consensus Model:** Quality through collaborative reasoning

- **Potential Integration:**
  - [ ] Implement Grok-style multi-agent reasoning for Claude team sessions
  - [ ] Visual representation of agent collaboration (thinking interface)
  - [ ] Specialized prompt templates for different agent roles
  - [ ] Comment threads and share functionality (Grok Build features)

---

## Architecture Changes

### Tab System
```
// OLD
Tab 1: Claude    Tab 2: Gemini    Tab 3: Codex    Tab 4: Copilot    Tab 5: Qwen    Tab 6: LLM

// NEW
Tab 1: Claude (Session 1)    Tab 2: Claude (Session 2)    Tab 3: Claude (Session 3)    [+]
```

### CLI Access Model
- **Primary Interface:** Claude CLI in tabs
- **Secondary Access:** Context transfer menu to run other CLIs with context
- **Background:** All CLIs installed, updatable, but not tab-based

### Team Mode
- **Behavior:** Unchanged in principle
- **Implementation:** One Claude session as supervisor, others as consultants
- **Enhancement Potential:** Multi-agent reasoning with Grok-inspired architecture

---

## Implementation Phases

### Phase 1: Core Refactoring
- [ ] Remove splash screen
- [ ] Refactor tab system to session-based model
- [ ] Update SessionContext for new tab architecture
- [ ] Test tab creation, switching, closing

### Phase 2: CLI Management
- [ ] Implement auto-install on first launch
- [ ] Create CLI version tracking
- [ ] Add background update capability
- [ ] CLI installation progress UI

### Phase 3: Dashboard Upgrade
- [ ] Replace GPU stats with Claude chat interface
- [ ] Implement web UI theme matching
- [ ] Test dashboard responsiveness
- [ ] Ensure conversation sync

### Phase 4: Enhanced Team Mode
- [ ] Research Grok-style multi-agent integration
- [ ] Prototype agent collaboration interface
- [ ] Implement specialized agent roles
- [ ] Add thinking/reasoning visualization

### Phase 5: NanoClaw Features
- [ ] Evaluate container isolation feasibility
- [ ] Implement scheduled background tasks
- [ ] Skills-based CLI extension system
- [ ] Agent swarm capability

---

## Technical Considerations

### CLI Installation on Windows
- **WSL Ubuntu Integration:** Maintain existing WSL Ubuntu setup
- **Binary Management:** Store CLI binaries in `~/.ai-cli-switcher/bin/`
- **Version Tracking:** Use SQLite (better-sqlite3) to track installed CLI versions
- **Update Mechanism:** Background process checks for updates without blocking UI

### Dashboard Web UI
- **Framework Options:**
  1. React component embedded in Electron (current approach)
  2. Claude's official web chat (requires API integration)
  3. Custom chat wrapper with message streaming
- **Recommendation:** React component with Anthropic SDK for real-time streaming

### Team Mode with Multi-Agent
- **Architecture:** Parallel Claude sessions with message routing
- **Coordination:** SessionContext manages inter-session communication
- **Thinking Interface:** Extend Terminal component to show reasoning steps

### Storage
- **Database Schema Changes:**
  - `cli_installations` table (CLI name, version, install_path, install_date)
  - `sessions` table (session_id, session_name, created_at)
  - `team_mode_config` table (session_id, role, is_supervisor)
  - `agent_config` table (session_id, agent_name, specialization, prompt_template)

---

## Design Consistency

### Color Palette (Maintained)
```
Background:        #0d1117
Surface:           #161b22
Surface Hover:     #1c2128
Border Primary:    #21262d
Border Subtle:     #30363d
Text Primary:      #e6edf3
Text Secondary:    #8b949e
Text Muted:        #484f58
```

### UI Changes (Minimal)
- Tab bar: Session names instead of CLI names
- Dashboard: Web UI with same color theme
- Header: "Claude" as primary label instead of CLI switcher
- All other components: Unchanged

---

## Research & References

### NanoClaw
- Lightweight Claude assistant with container isolation, agent swarms, scheduled tasks
- AI-native setup with skills-based extensibility
- Reference: [NanoClaw - Personal Claude Assistant](https://nanoclaw.net/)
- Security features worth evaluating for Windows sandboxing

### Grok 4.20 Multi-Agent System
- 4-Agent architecture (Coordinator, Research, Math/Coding, Creative)
- Real-time internal collaboration with verification loops
- Live reasoning interface showing agent thinking
- Reference: [xAI Grok 4.20 Multi-Agent Features](https://www.adwaitx.com/grok-4-20-beta-multi-agent-features/)
- Inspiration for enhancing team mode interaction model

### OpenClaw
- Current dashboard integration already in place
- Web UI theme matching opportunities

---

## Success Criteria

- ✅ App launches without splash screen
- ✅ Tab system is session-based (multiple Claude sessions)
- ✅ All CLIs auto-install on first launch
- ✅ Dashboard shows Claude chat instead of GPU stats
- ✅ Team mode functions with multiple Claude sessions
- ✅ Visual layout matches current design (minimal changes)
- ✅ Windows build is performant and stable
- ✅ Background CLI updates don't block UI

---

## Questions & Open Items

1. **Dashboard Implementation:** Use embedded React component with Anthropic SDK or integrate Claude's web chat UI?
2. **Team Mode Visualization:** How should multi-agent reasoning be shown to users?
3. **Context Transfer:** How do users access other CLIs when tab system is Claude-only?
4. **Agent Specialization:** Should Claude sessions have different prompt instructions for different roles?
5. **Configuration Storage:** Where should team mode settings and agent configurations live?

---

**Next Step:** User review and approval. Then proceed to Phase 1 implementation on Windows dev machine.
