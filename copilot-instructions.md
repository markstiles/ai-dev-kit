<!-- Skill Groups 
Until skills are supported in GitHub Copilot, this section is reserved for manually tracking the skills relevant to this project.
-->

<!-- Developer Onboarding -->
- [Setup Guide](./instructions/setup/setup.instructions.md)
- [Troubleshooting](./instructions/setup/troubleshooting.instructions.md)
- [Environment Matrix](./instructions/setup/environment-matrix.instructions.md)
- [Change Log for AI](./instructions/setup/change-log-for-ai.instructions.md)

<!-- Global Instructions -->
- [Nextjs Guidelines](./instructions/component-files/nextjs-guidelines.instructions.md)
- [Solution Context](./instructions/global/solution-context.instructions.md)
- [Jira](./instructions/tools/jira.instructions.md)

<!-- Coding Principles -->
## Coding Principles

- **DRY (Don't Repeat Yourself)**: Do not duplicate logic, configuration, or documentation across multiple files. Centralize shared content in one location and reference it from others. When you find yourself writing the same thing in more than one place, extract it into a single source of truth.

<!-- Agent Instructions -->
## Phase-Based Agents

This project uses a phased agent pipeline. Each phase operates independently but outputs structured data that downstream phases can consume.

| Phase | Agent | Description |
|-------|-------|-----------|
| 1 | `@Project Management` | Deep-dive into a Jira project — classifies tickets, extracts fields, identifies shared data, and outputs a structured JSON to `.solution/projects/`. Delegates to `@Setup` if the project has not been bootstrapped. |
| 2 | `@Development` | Unified development agent — builds Sitecore items and Next.js code from Jira tickets or Project Management. Coordinates ticket-level skills and provides on-demand theme generation and accessibility auditing. |
| 3 | `@Content Migration` | *(scaffold)* Gathers content assets and populates Sitecore items using the Sitecore Authoring CLI |

### Development Scopes

The `@Development` agent supports three work scopes, determined at the start of each session:

| Scope | Description |
|-------|-------------|
| **Single ticket** | Build Sitecore items + Next.js code from one Jira ticket key |
| **Multiple tickets** | Build a set of Jira tickets with dependency ordering |
| **Project Management** | Process a Project Management JSON, building tickets in dependency order |

Theme generation and accessibility auditing are available on-demand during any session.

### Development Skills

The agent dispatches ticket-level work through a Jira-first pipeline:

- **Per-ticket coordination** → `jira-ticket-developer` skill (classifies ticket, gathers variables, detects Figma/Confluence needs, routes to appropriate skills)
- **Figma work** → `figma-developer` skill (design implementation, token sync, theme generation — called by jira-ticket-developer when ticket has Figma URL)
- **Component tickets** → `xmc-component` skill (renderings, datasource templates, Next.js component files)
- **Page tickets** → `xmc-page` skill (page templates, placeholder settings, branch templates)
- **Enumeration tickets** → `xmc-enumeration` skill (enum/taxonomy folders and value items)

### Post-Development Skills

- **Component testing** → `automated-component-testing` skill (visual diff vs Figma, functional testing, WCAG 2.2 AA accessibility, Lighthouse audit)
- **Content population** → `xmc-content-population` skill (create test pages, datasource instances, layout XML for ticket validation and content migration)
