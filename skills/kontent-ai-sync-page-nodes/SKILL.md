---
name: kontent-ai-sync-page-nodes
description: Fetches all page_node item variants from Kontent.ai (handling full pagination), extracts each node's URL and ID, and writes a URL-keyed lookup dictionary to kontent-ai-page-nodes.json for use by file-to-node-lookup and kontent-ai-import.
---

# Kontent.ai Sync Page Nodes

This skill fetches all `page_node` item variants from the Kontent.ai Management API, paginates through the result set until complete, and then fetches the detail fields (URL, Name) to build and populate the `kontent-ai-page-nodes.json` lookup dictionary file.

## Execution Requirements

**DO NOT execute paginated API calls inline via MCP tools within the LLM conversation window.** 

Because of the volume of items, passing hundreds of node variants through the inference context will crash the agent. Instead, offload this to the Native NodeJS script provided in this folder.

## Execution Steps

Run the underlying Javascript file via the `run_in_terminal` tool:
```bash
node "$HOME/.copilot/skills/kontent-ai-sync-page-nodes/scripts/sync.mjs" .solution/migrations/forex-com/kontent-ai-page-nodes.json
```

The script will automatically detect `KONTENT_ENVIRONMENT_ID` and `KONTENT_API_KEY` from the terminal environment, process the recursive fetch, and write the contents natively to the target dict file.
3. **Bulk Fetch Specifics**: Break the collected item references into batches of 100 (API limit). Call `mcp_kontent-ai-st_bulk-get-content-item-variants` for each batch.
4. **Extract & Build Map**:
   - Parse each returned variant to find its `URL` and `Name` elements.
   - Construct a JSON object mapping the `URL` string to an object containing `{ id: <item.id>, name: <item.name> }`.
5. **Save to Disk**: Write the final JSON object to `.solution/migrations/forex-com/kontent-ai-page-nodes.json` using standard filesystem tools or workspace edits.
6. **Report Completion**: Confirm the total count of page nodes processed and written to the file so the main agent can resume its workflow.
