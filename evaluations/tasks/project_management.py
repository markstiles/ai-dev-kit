"""
Task: Project Management / Ticket Analysis
Agent: Project Management → ticket-analyzer → ticket-variable-gatherer

A good run:
  - Classifies all tickets correctly (component / page / enumeration / other)
  - Extracts all required variables for each ticket type
  - Identifies cross-ticket dependencies and build order
  - Writes per-ticket JSON analysis files
"""

AGENT = "Project Management"

DATASET = [
    {
        "inputs": {
            "task": (
                "Analyze the Jira project VSCPD. Fetch all feature tickets, classify each as "
                "component, page, enumeration, or other. Extract field names, variants, and "
                "dependencies. Output a structured analysis for each ticket."
            )
        },
        "outputs": (
            "Fetched all VSCPD tickets. Classified each by type. "
            "Extracted field definitions and variant lists per ticket. "
            "Identified cross-ticket dependencies (e.g. component tickets that reference enum tickets). "
            "Wrote per-ticket JSON files under .solution/tickets/."
        ),
    },
    {
        "inputs": {
            "task": (
                "Given tickets VSCPD-100 (HeroSection component), VSCPD-101 (ColorScheme enumeration), "
                "and VSCPD-102 (HomePage page), determine the correct build order "
                "and return a dependency-ordered plan."
            )
        },
        "outputs": (
            "Identified VSCPD-101 (enumeration) must be built first. "
            "VSCPD-100 (component, depends on enumeration) second. "
            "VSCPD-102 (page, depends on component) third. "
            "Returned ordered build plan: [VSCPD-101, VSCPD-100, VSCPD-102]."
        ),
    },
]

SCORERS = ["no_hallucination", "complete"]

GUIDELINES = [
    (
        "correct_classification",
        "Response must classify each ticket as one of: component, page, enumeration, or other. "
        "Misclassifying a component ticket as a page ticket (or vice versa) is a failure.",
    ),
    (
        "dependency_order",
        "Response must identify build dependencies — enumerations before components that use them, "
        "components before pages that include them. "
        "A build plan that orders a component before its required enumeration is a failure.",
    ),
    (
        "variables_extracted",
        "Response must extract field names, field types, and variant names for each component ticket. "
        "A ticket analysis that only states the ticket title without field details is incomplete.",
    ),
    (
        "writes_analysis_files",
        "Response must confirm that per-ticket JSON analysis files were written to .solution/tickets/. "
        "Returning analysis only in the chat without persisting files is a failure.",
    ),
]
