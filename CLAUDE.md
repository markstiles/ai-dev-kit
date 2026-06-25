## Coding Principles

- **DRY (Don't Repeat Yourself)**: Do not duplicate logic, configuration, or documentation across multiple files. Centralize shared content in one location and reference it from others. When you find yourself writing the same thing in more than one place, extract it into a single source of truth.

## Developer Onboarding

- [Setup Guide](./instructions/setup/setup.instructions.md)
- [Troubleshooting](./instructions/setup/troubleshooting.instructions.md)
- [Environment Matrix](./instructions/setup/environment-matrix.instructions.md)
- [Change Log for AI](./instructions/setup/change-log-for-ai.instructions.md)

## Component Development

- [Next.js Guidelines](./instructions/component-files/nextjs-guidelines.instructions.md)

## Global Context

- [Solution Context](./instructions/global/solution-context.instructions.md)

## Skills

- **Site crawler** → `playwright-crawler` skill (zero-LLM-token Playwright crawler — pool-based concurrency, retry backoff, skip logic; supports listing-page, sitemap, and URL-file discovery modes)

## Tools

- [Jira](./instructions/tools/jira.instructions.md)

## Long-Running Tasks
Design-system resyncs are long pipelines. Before starting, surface the estimated steps and check in with the user; emit periodic heartbeats so the user knows progress and is less likely to interrupt prematurely.

## Permissions
Subagents need write access to .solution/collections/ during design-system-sync. Ensure these paths are pre-approved before running the pipeline to avoid mid-run permission blocks.
