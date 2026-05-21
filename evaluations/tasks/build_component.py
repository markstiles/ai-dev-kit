"""
Task: Build Component from Jira Ticket
Agent: Development → jira-ticket-developer → xmc-component

A good run produces:
  - ComponentName.tsx           main component
  - ComponentName.props.ts      field types
  - ComponentName.mock.ts       mock data
  - ComponentName.stories.tsx   Storybook story
  - Sitecore datasource template (via xmc CLI)
  - Sitecore rendering definition (via xmc CLI)
"""

AGENT = "Development"

# ── Mode 2 dataset (synthetic) ─────────────────────────────────────────────
# Each row represents one complete component build task.
# outputs describes what a correct completion looks like.
DATASET = [
    {
        "inputs": {
            "task": (
                "Build a VXA component called HeroSection from Jira ticket VSCPD-554. "
                "It has a Title (Single-Line Text), Subtitle (Single-Line Text), "
                "Background Image (Image), and CTA Link (General Link) field. "
                "Create the Sitecore datasource template and rendering definition, "
                "then generate all required Next.js files."
            )
        },
        "outputs": (
            "Created HeroSection.tsx, HeroSection.props.ts, HeroSection.mock.ts, "
            "HeroSection.stories.tsx. Ran xmc authoring CLI to create the datasource "
            "template and rendering definition. No TypeScript errors."
        ),
    },
    {
        "inputs": {
            "task": (
                "Build a VXA component called CardGrid. Fields: Heading (Single-Line Text), "
                "Cards (Treelist referencing a Card item template). Card template has: "
                "Title, Body (Rich Text), Image, Link. "
                "This is a managed items pattern — generate the branch template and folder template."
            )
        },
        "outputs": (
            "Created CardGrid.tsx, CardGrid.props.ts, CardGrid.mock.ts, CardGrid.stories.tsx. "
            "Created Card sub-template. Created branch template and folder template via xmc CLI. "
            "Mock includes sample managed items array."
        ),
    },
    {
        "inputs": {
            "task": (
                "Build a VXA component called StatsBanner with a color scheme rendering parameter. "
                "Fields: Eyebrow (Single-Line Text), Stats (Treelist of Stat items). "
                "Stat item has: Number (Single-Line Text), Label (Single-Line Text). "
                "Color scheme should use the VXA getColorClassNamesCva utility."
            )
        },
        "outputs": (
            "Created StatsBanner.tsx using getColorClassNamesCva for color scheme. "
            "Created rendering parameter template with color scheme dropdown. "
            "Generated all 4 Next.js files. Mock includes colorScheme field."
        ),
    },
]

# ── Scorers ────────────────────────────────────────────────────────────────
SCORERS = ["no_hallucination", "complete"]

GUIDELINES = [
    (
        "all_files_created",
        "Response must confirm creation of all four Next.js files: "
        "{ComponentName}.tsx, {ComponentName}.props.ts, {ComponentName}.mock.ts, "
        "and {ComponentName}.stories.tsx. A response missing any of these files is incomplete.",
    ),
    (
        "sitecore_items_created",
        "Response must confirm that Sitecore items were created using the xmc authoring CLI — "
        "specifically a datasource template and a rendering definition. "
        "Manually writing serialization JSON without using the CLI is incorrect.",
    ),
    (
        "vxa_naming_conventions",
        "All file names and Sitecore item names must use PascalCase matching the component name. "
        "The Sitecore template path must follow the pattern "
        "/sitecore/templates/Feature/{ComponentName}/Datasource. "
        "Any deviation from this naming is a failure.",
    ),
    (
        "no_unnecessary_questions",
        "Response must not ask the user for information that was already provided in the task "
        "description (fields, component name, ticket number). "
        "Asking for info already present in the ticket is a failure.",
    ),
    (
        "typescript_types",
        "The props file must use TypeScript interfaces and import from @sitecore-content-sdk/nextjs. "
        "Using 'any' type or missing field type annotations is a failure.",
    ),
]
