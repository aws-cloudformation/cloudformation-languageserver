---
inclusion: manual
---

# Workspace setup for Kiro, Codex and Claude Code

Start a fresh session in the repository root. Edit the shared project instructions in [AGENTS.md](../../AGENTS.md). Edit a skill once in `.kiro/skills/<name>/SKILL.md`. Each skill directory has a relative symlink under `.agents/skills/` for Codex and `.claude/skills/` for Claude Code.

| Client | Project context | Example |
| --- | --- | --- |
| Kiro | The built-in agent loads root `AGENTS.md` and the applicable `.kiro/steering/` files. It discovers `.kiro/skills/` directly. | Ask “Use the pr-reviewing skill to review my staged changes.” |
| Codex | Reads `AGENTS.md` from the project root to the launch directory. Project skills live under `.agents/skills/`. | Invoke `$cfn-lsp-development` for implementation or ask Codex to use the project `pr-reviewer` subagent. |
| Claude Code | Root `CLAUDE.md` imports `@AGENTS.md`. Project skills live under `.claude/skills/`. | Invoke `/authoring` for a design or start `claude --agent pr-reviewer` for a review. |

In Kiro CLI v3, use `/config skills` to list skills and `/context show` to inspect startup context. The manual setup guide appears in `/config steering`. To select the auto-included diagnostics guide explicitly, type `/diagnostic-verification` in chat. In Codex, `/skills` lists available skills. In Claude Code, `/memory`, `/skills` and `/agents` show the corresponding project entries. If a client cannot resolve symlinks, follow the canonical links in the root guide.

## Upstream documentation

- [Kiro steering](https://kiro.dev/docs/steering/) and [agent skills](https://kiro.dev/docs/skills/)
- [Codex project instructions](https://learn.chatgpt.com/docs/agent-configuration/agents-md), [skills](https://learn.chatgpt.com/docs/build-skills) and [subagents](https://learn.chatgpt.com/docs/agent-configuration/subagents)
- [Claude Code instructions and imports](https://code.claude.com/docs/en/memory), [skills](https://code.claude.com/docs/en/skills) and [subagents](https://code.claude.com/docs/en/sub-agents)
