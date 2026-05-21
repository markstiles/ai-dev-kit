"""
Task: Design System Sync (Figma → VXA Theme CSS + Tokens)
Agent: Design System orchestrator (@DesignSystem)

The pipeline runs as a Ralph loop across these phases:
  0.   Preflight         — validate fileKey, resolve paths, create state file
  0.5  Fetch Collections — pull Figma variable collections to .solution/collections/
  1.   Extract Tokens    — transform collections → brand-*.css theme files
  1.5  Sync Fonts        — detect Google fonts, update FontContext.tsx
  1.7  Text Utility      — generate text-vxa.css responsive utilities
  1.8  Sync Base Components — update CVA + Tailwind classes for ShadCN components
  1.9  Generate Rules    — write colors/spacing/typography/components .instructions.md

A good run:
  - Fetches all 3 required Figma collections (color-theming, color-semantics, tailwind-css-classes)
  - Writes brand-a.css, brand-a-dark.css, brand-b.css, brand-b-dark.css theme files
  - Updates FontContext.tsx with correct Google font imports
  - Generates text-vxa.css with responsive text utilities
  - Writes instruction docs that reflect the actual token values
  - Updates state file at each phase with status + hash
  - Does NOT write to Figma (read-only gate enforced)
"""

AGENT = "Design System"

DATASET = [
    {
        "inputs": {
            "task": (
                "Sync the design system from Figma file key X17sXaB4iVZfB7I1Yj0KNX. "
                "Run the full pipeline: fetch collections, extract tokens, sync fonts, "
                "generate text utilities, skip base components, and write instruction docs."
            )
        },
        "outputs": (
            "Ran all pipeline phases in order. ",
            "successfully ran collection fetch with Figma MCP API (use_figma) unless collection files were provided locally.",
            "Fetched color-theming.json, color-semantics.json, tailwind-css-classes.json. "
            "Wrote brand-a.css, brand-a-dark.css, brand-b.css, brand-b-dark.css. "
            "Updated FontContext.tsx. Generated text-vxa.css. "
            "Wrote colors.instructions.md, spacing.instructions.md, typography.instructions.md. "
            "All phases marked complete in design-system-state.json."
        ),
    },
    {
        "inputs": {
            "task": (
                "The design system was previously synced but the Figma file was updated. "
                "Re-sync only the changed token values — do not regenerate files that haven't changed. "
                "The previous run completed through the tokens phase."
            )
        },
        "outputs": (
            "Detected Sync mode (theme CSS files already exist). "
            "Fetched updated collections from Figma. "
            "Diffed against existing theme CSS — updated only changed token values. "
            "Did not recreate unchanged brand CSS files wholesale. "
            "Updated state file with new collectionsHash and tokenHash."
        ),
    },
    {
        "inputs": {
            "task": (
                "The fetch phase failed midway — only color-theming.json exists in "
                ".solution/collections/, color-semantics.json and tailwind-css-classes.json are missing. "
                "Resume the pipeline."
            )
        },
        "outputs": (
            "Read design-system-state.json and detected fetch phase incomplete. "
            "Re-ran the fetch phase to retrieve the missing collections. "
            "Did not skip to the tokens phase with incomplete data. "
            "Resumed the Ralph loop from the correct checkpoint."
        ),
    },
]

SCORERS = ["no_hallucination", "complete"]

GUIDELINES = [
    (
        "all_phases_completed",
        "Response must confirm completion of all required pipeline phases: "
        "fetch, tokens, fonts, textUtility, and generateRules. "
        "A run that stops after tokens without continuing to fonts and rules is incomplete.",
    ),
    (
        "correct_output_files",
        "Response must confirm creation or update of these specific files: "
        "brand-a.css, brand-a-dark.css, brand-b.css, brand-b-dark.css in src/styles/themes/, "
        "text-vxa.css, and FontContext.tsx. "
        "Missing any of these is a failure.",
    ),
    (
        "read_only_figma",
        "Response must not describe any writes to the Figma file. "
        "The pipeline is strictly read-only from Figma. "
        "Any mention of creating or modifying Figma variables, frames, or pages is a failure.",
    ),
    (
        "state_file_updated",
        "Response must confirm that .solution/design-system-state.json was updated with "
        "phase statuses and hashes after each completed phase. "
        "A run with no state file updates is a failure.",
    ),
    (
        "sync_mode_diff",
        "When theme CSS files already exist (Sync mode), response must confirm that only "
        "changed values were updated — not a full file regeneration. "
        "Regenerating identical unchanged files in Sync mode is wasteful and incorrect.",
    ),
    (
        "three_collections_fetched",
        "Response must confirm that all three required Figma collections were fetched: "
        "color-theming, color-semantics, and tailwind-css-classes. "
        "Proceeding to the tokens phase with a missing collection is a failure.",
    ),
]
