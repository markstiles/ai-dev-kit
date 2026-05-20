# Environment Matrix

## How to Read This Matrix
Each row represents a supported onboarding path. Choose the row matching your role and OS.

## Matrix

| Role | OS | Runtimes | Required Tools | Local Services | Setup Path | Caveats |
|------|----|----------|---------------|----------------|------------|---------|
| FE Developer | macOS | Node.js LTS, npm | Git, VS Code | None | `npm install` → `.env.local` → `npm run dev` | — |
| FE Developer | Windows | Node.js LTS, npm | Git, VS Code | None | `npm install` → `.env.local` → `npm run dev` | Use Git Bash or WSL for shell scripts |
| Full-stack | macOS | Node.js LTS, npm, .NET | Git, VS Code, Docker Desktop | Sitecore CM (Docker) | Docker setup via `local-containers/` | Requires Docker license |
| Full-stack | Windows | Node.js LTS, npm, .NET | Git, VS Code, Docker Desktop | Sitecore CM (Docker) | Docker setup via `local-containers/` | PowerShell scripts require Admin; Docker Desktop requires Hyper-V |

## Notes
- Windows PowerShell scripts in `local-containers/scripts/` (e.g., `init.ps1`, `up.ps1`) must be run as Administrator.
- Docker-based setup is optional for FE-only developers.
- AI workflow tools (Copilot, MCP servers) are recommended but not required for basic setup.
- Node.js LTS version 22.x or newer is recommended. Newer versions are acceptable.
