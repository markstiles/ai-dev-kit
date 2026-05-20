# Change Log for AI

## Purpose
This file records setup-impacting changes so that AI-assisted onboarding guidance stays current. When the `@Onboarding` agent detects stale guidance, it should check this log first.

## What Belongs Here
- Runtime version changes (Node.js, npm, .NET)
- Package manager changes
- Environment configuration changes (new env vars, changed defaults)
- Startup script changes
- Docker or devcontainer changes
- Service dependency changes
- New required setup steps
- Project re-bootstrap events

## Entries

### 2026-04-16 — Re-bootstrap (new Figma file)
- **Change summary:** Re-bootstrapped project via `@Onboarding` agent. Figma file URL changed from `VXA-Master-File` (`X17sXaB4iVZfB7I1Yj0KNX`) to `AGENTIC-TESTING` (`38Pc9w5G0OdJStO5GwuqJr`). Jira key (`VSCPD`), site name (`qa`), and Sitecore env vars unchanged.
- **Setup impact:** `.solution/project-config.json` updated with new Figma URL. `README.md` Project Management section updated. `.env.local` unchanged (values identical, Jira credentials preserved).
- **Docs updated:** `change-log-for-ai.instructions.md`
- **Human confirmation status:** Confirmed by bootstrapping developer.

### 2026-04-15 — Re-bootstrap
- **Change summary:** Re-bootstrapped project via `@Onboarding` agent. Site name changed from `solovay-s` to `qa`. Sitecore environment variables updated.
- **Setup impact:** `.solution/project-config.json` updated. `headapps/nextjs-content-sdk/.env.local` merged with new Sitecore vars (Jira credentials preserved). `README.md` site name updated.
- **Docs updated:** `change-log-for-ai.instructions.md`
- **Human confirmation status:** Confirmed by bootstrapping developer.

### 2026-04-15 — Project Bootstrapped
- **Change summary:** Initial project bootstrap via `@Onboarding` agent.
- **Setup impact:** `.solution/project-config.json` created with project metadata. `headapps/nextjs-content-sdk/.env.local` updated with Sitecore environment for site `solovay-s`. `README.md` updated with Project Management section.
- **Docs updated:** `setup.instructions.md`, `troubleshooting.instructions.md`, `environment-matrix.instructions.md`, `change-log-for-ai.instructions.md`
- **Human confirmation status:** Confirmed by bootstrapping developer.
