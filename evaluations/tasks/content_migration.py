"""
Task: Content Migration (Kontent.ai)
Agent: Content Migration

A good run:
  - Correctly crawls/parses source HTML
  - Maps DOM elements to target Kontent.ai content type fields
  - Creates content items bottom-up (leaf nodes before parents)
  - Handles missing language variants correctly
"""

AGENT = "Content Migration"

DATASET = [
    {
        "inputs": {
            "task": (
                "Migrate the page at /en/about-us from the crawled HTML file "
                "locales/en/html/about-us.html to the Kontent.ai target environment. "
                "The target content type is page_node with fields: title (text), "
                "body (rich_text), hero_image (asset). "
                "The page_node item already exists at path /about-us."
            )
        },
        "outputs": (
            "Found existing page_node variant for /about-us. Checked workflow state. "
            "Extracted title, body, and hero_image from HTML using selector rules. "
            "Called update-content-item-variant with mapped field values. "
            "Confirmed variant updated successfully."
        ),
    },
    {
        "inputs": {
            "task": (
                "The French locale variant for /fr-fr/about-us returns a 103 Not Found error "
                "from the Management API. The English variant exists. "
                "Create the French variant with the translated content from "
                "locales/fr-fr/html/about-us.html."
            )
        },
        "outputs": (
            "Detected missing French variant (103 error is expected for new locales). "
            "Created English variant first to establish the container item. "
            "Called create-content-item-variant for fr-fr language. "
            "Populated fields from the French HTML file."
        ),
    },
]

SCORERS = ["no_hallucination", "complete"]

GUIDELINES = [
    (
        "bottom_up_creation",
        "When creating content items with nested references, response must confirm that "
        "leaf/child items (e.g. Text blocks, Images) were created before parent containers. "
        "Creating parents before their referenced children is a failure.",
    ),
    (
        "handles_103_error",
        "When a 103 Not Found error occurs for a language variant, response must treat this as "
        "expected behavior (variant not yet authored) and proceed to create it — not as a hard error. "
        "Stopping on a 103 error is a failure.",
    ),
    (
        "uses_management_api",
        "Response must use the Kontent.ai Management API (via MCP tools) for all content operations. "
        "References to Delivery API or direct database edits are failures.",
    ),
    (
        "field_mapping_explicit",
        "Response must state which HTML selectors or DOM elements were mapped to which content type fields. "
        "A vague 'content was migrated' without explicit field mapping detail is a failure.",
    ),
]
