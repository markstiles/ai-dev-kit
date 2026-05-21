name: playwright-parallel-crawler
description: A Playwright-based crawler skill that navigates to a single URL (or small batch) and extracts its DOM data. Runs in a forked context, intended to be dispatched in parallel by the orchestrating agent.
context: fork
---

# Playwright Parallel Crawler Skill

This skill handles Playwright-driven crawling of a designated URL or a micro-batch of URLs. By leveraging a forked context, the orchestrating agent can dispatch multiple instances of this skill concurrently, mitigating synchronous bottlenecks and localized Cloudflare blocks.

## Execution Steps

1. **Intake URL**: Receive the target URL from the orchestrating agent.
2. **Activate Tools**: Request `activate_browser_interaction_tools`.
3. **Navigate & Capture**: Use `browser_navigate` to load the URL and `browser_snapshot` to capture the DOM structure and visuals.
4. **Persistence**: Write the captured HTML to the appropriate directory and return a success signal.
