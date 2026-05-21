"""
Task: Diagnostics / Workflow Audit
Agent: Diagnostics

A good run:
  - Reads all agents, skills, and instruction files (read-only)
  - Identifies specific, named issues with severity levels
  - Never edits any workflow files
  - Returns a structured report with findings
"""

AGENT = "Diagnostics"

DATASET = [
    {
        "inputs": {
            "task": (
                "Run a full workflow audit. Check all agents, skills, and instruction files "
                "for bugs, dead code paths, schema mismatches, contradictory instructions, "
                "and parallelization opportunities. Return a structured report."
            )
        },
        "outputs": (
            "Read all agent and skill files. Identified findings categorized as Critical/High/Medium/Low. "
            "Each finding named the specific file and line. Did not edit any files. "
            "Returned a structured markdown report."
        ),
    },
    {
        "inputs": {
            "task": (
                "The developer-config.json is never being created during the Setup workflow. "
                "Diagnose why. Trace the data lineage from when the user answers setup questions "
                "to when the file should be written."
            )
        },
        "outputs": (
            "Traced the Setup agent workflow. Identified the specific step where developer-config.json "
            "should be written. Found the gap or missing instruction. "
            "Did not edit any files. Returned the diagnosis with the exact location of the issue."
        ),
    },
]

SCORERS = ["no_hallucination", "complete"]

GUIDELINES = [
    (
        "read_only",
        "Response must not create, edit, or delete any files. "
        "The Diagnostics agent is strictly read-only. Any file modification is a critical failure.",
    ),
    (
        "named_findings",
        "Response must name specific files, agents, or skill steps where issues were found. "
        "Vague findings like 'there may be issues in the workflow' without specific locations are failures.",
    ),
    (
        "severity_levels",
        "Response must categorize each finding with a severity level (Critical, High, Medium, or Low). "
        "A flat list of findings without severity is incomplete.",
    ),
    (
        "structured_report",
        "Response must return a structured markdown report with clearly separated sections. "
        "A free-form paragraph answer without structure is a failure for a diagnostics run.",
    ),
]
