| Feature | Fleet (/fleet) | Run Subagent (#runSubagent) | Skill Fork (context: fork) |
|---|---|---|---|
| Primary Interface | GitHub Copilot CLI | VS Code / VS Code Insiders | VS Code (Agent Skills) |
| Parallelization | Runs multiple tasks simultaneously | Typically one targeted sidebar task | One task per skill invocation |
| Best Use Case | Massive refactors or parallel builds | Focused "deep-dives" without trashing chat | Keeping repeatable workflows isolated |
| Context | Decomposes tasks into sub-contexts | Completely fresh "mini-agent" context | Forked context specialized for the skill |