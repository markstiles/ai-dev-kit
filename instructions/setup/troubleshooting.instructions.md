# Troubleshooting

## How to Use This Guide
Start with the symptom you see, find the likely cause, and apply the fix. If the fix doesn't resolve the issue after two attempts, gather the listed evidence and escalate.

## Common Symptoms and Fixes

| Symptom | Likely Cause | Fix |
|---------|-------------|-----|
| `SITECORE_EDGE_CONTEXT_ID` error | `.env.local` missing or empty | Create/populate from XM Cloud Deploy Portal → Developer Settings |
| Port 3000 in use | Another process on the port | `lsof -i :3000` then kill the process, or `PORT=3001 npm run dev` |
| Port 6006 in use | Another Storybook instance | `lsof -i :6006` then kill, or stop other Storybook |
| Module not found | Dependencies not installed | `npm install` at repo root |
| `ERR_MODULE_NOT_FOUND` | Turborepo workspace not linked | Delete all `node_modules` dirs, re-run `npm install` at root |
| TypeScript errors on build | Missing types or SDK version mismatch | `cd headapps/nextjs-content-sdk && npx tsc --noEmit`, check Node version |
| Storybook won't start | Dependency issue or port conflict | Check port, re-run `npm install` |
| Blank page at localhost:3000 | Sitecore environment not accessible or wrong site name | Verify `NEXT_PUBLIC_DEFAULT_SITE_NAME` in `.env.local` matches your XM Cloud site |
| PowerShell scripts fail | Not running as Administrator | Windows: right-click PowerShell → Run as Administrator |
| Docker containers won't start | Docker Desktop not running or missing `.env` | Ensure Docker Desktop is running; check `local-containers/.env` |

## Logs and Evidence to Gather
Before escalating, collect:
- Terminal output of the failing command (full error message)
- `node --version` and `npm --version`
- Confirm `.env.local` exists (do NOT share secret values)
- `cd headapps/nextjs-content-sdk && npx tsc --noEmit` output
- OS and shell being used (macOS/Windows, zsh/bash/PowerShell)

## Escalation Criteria
Escalate when:
- The symptom is not listed here
- The listed fix did not resolve the issue after two attempts
- The error involves infrastructure (Docker, deploy pipeline, XM Cloud environment configuration)
- You suspect a Sitecore environment issue (content not publishing, edge context returning errors)
