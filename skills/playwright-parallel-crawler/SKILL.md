name: playwright-parallel-crawler
description: A Playwright-based crawler skill that navigates to a URL, optionally waits for dynamic content to render, captures the full DOM, and writes it to a file. Runs in a forked context, intended to be dispatched in parallel by the orchestrating agent.
context: fork
---

# Playwright Parallel Crawler Skill

This skill handles Playwright-driven crawling of a designated URL or a micro-batch of URLs. By leveraging a forked context, the orchestrating agent can dispatch multiple instances of this skill concurrently, mitigating synchronous bottlenecks and localized Cloudflare blocks.

## Parameters

The orchestrating agent passes these as part of the task prompt:

| Parameter | Required | Description |
|---|---|---|
| `url` | Yes | The full URL to navigate to |
| `outputPath` | Yes | Absolute path to write the HTML file |
| `waitForSelector` | No | CSS selector to wait for before capturing. Use when the page loads content dynamically (e.g. SXA Search). Waits up to 30 seconds. |
| `overwrite` | No | If `true`, overwrite the output file even if it already exists. Default: `false` (skip if file present). |

## Execution Steps

1. **Intake parameters**: Receive `url`, `outputPath`, and optional `waitForSelector` / `overwrite` from the orchestrating agent.
2. **Check overwrite**: If `overwrite` is `false` and `outputPath` already exists as a non-empty file, skip and return success immediately.
3. **Activate Tools**: Request `activate_browser_interaction_tools`.
4. **Navigate**: Use `browser_navigate` to load the URL.
5. **Wait for dynamic content** *(if `waitForSelector` provided)*: Poll using `browser_snapshot` until the selector is present in the DOM, or until 30 seconds elapses. If the selector never appears, log a warning and proceed with whatever content is available.
6. **Capture**: Use `browser_snapshot` to capture the full rendered DOM.
7. **Persist**: Write the captured HTML to `outputPath`, creating any missing parent directories. Return a success or failure signal to the orchestrating agent.
