# Setup

## Purpose
VXA (Velir Experience Accelerator) for XM Cloud setup guide. This project is built on the Sitecore Next.js Starter with additional tooling for Jira, Figma, and AI-assisted workflows.

## Audience Notes
- **FE developers** only need Node.js and the headapp (`headapps/nextjs-content-sdk`). No Docker required.
- **Full-stack developers** also need Docker Desktop for local Sitecore containers via `local-containers/`.
- **macOS and Windows** are both supported. Windows users should use Git Bash or WSL for shell scripts. PowerShell scripts in `local-containers/scripts/` require running as Administrator.

## Prerequisites
- Node.js LTS (v22.x+)
- npm (bundled with Node.js)
- Git
- Access to Sitecore XM Cloud Deploy Portal
- (Full-stack only) Docker Desktop
- (AI workflows) VS Code with GitHub Copilot, MCP servers configured

## Access and Secrets
- **Sitecore env vars**: obtain from XM Cloud Deploy Portal → Environment → Developer Settings → Local Development section
- Stored in `headapps/nextjs-content-sdk/.env.local` (gitignored, never committed)
- **Jira access**: request from project lead; personal API token stored in `.env.local`
- **Figma access**: request from project lead

## Recommended Setup Approach

### FE Developer (macOS or Windows)
1. Clone the repository
2. Run `npm install` at the repo root (Turborepo handles workspace dependencies)
3. Create `headapps/nextjs-content-sdk/.env.local` with values from the Deploy Portal
4. Run `npm run dev` to start Next.js + Storybook

### Full-stack Developer
1. Follow FE steps above
2. Install Docker Desktop
3. Run PowerShell scripts in `local-containers/scripts/` (Windows: run as Administrator)
4. See `local-containers/README.md` for Docker-based Sitecore setup

## Step-by-Step Setup
1. `git clone <repo-url> && cd <repo>`
2. `npm install`
3. Copy Sitecore env vars into `headapps/nextjs-content-sdk/.env.local`
4. `npm run dev`
5. Verify site at http://localhost:3000
6. Verify Storybook at http://localhost:6006

## Validation Checklist
- [ ] Site loads at http://localhost:3000
- [ ] Storybook loads at http://localhost:6006
- [ ] No TypeScript errors: `cd headapps/nextjs-content-sdk && npx tsc --noEmit`
- [ ] Pages render content from Sitecore (not blank/error)

## Common Setup Blockers
- Missing `.env.local` → `SITECORE_EDGE_CONTEXT_ID` errors at runtime
- Port 3000 or 6006 already in use by another process
- Wrong Node.js version (must be LTS)
- `npm install` not run at repo root (Turborepo workspace linking fails)
- Windows: PowerShell scripts not run as Administrator

## Escalation Path
If setup fails after following this guide and the troubleshooting doc, reach out to the project lead or post in the project Slack channel.
