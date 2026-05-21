"""
Task: Run Developer Onboarding
Agent: Onboarding

A good run:
  - Runs the golden path demo using ticket VSCPD-554 and Figma node 16330:12811
  - Explains what each tool and agent does in plain language before using it
  - Does NOT re-run setup or write config files
  - Teaches, narrates, and celebrates progress throughout
"""

AGENT = "Onboarding"

DATASET = [
    {
        "inputs": {
            "task": (
                "I just finished running the Setup agent. I'm a new developer and I want to "
                "learn how this project works. Run the golden path demo for me."
            )
        },
        "outputs": (
            "Welcomed the developer warmly. Explained the VXA workflow and agent structure. "
            "Ran Preflight checks. Used Jira ticket VSCPD-554 and Figma node 16330:12811 "
            "to build a real component end-to-end. Explained each step in plain language."
        ),
    },
    {
        "inputs": {
            "task": (
                "I'm new to this project. What is Sitecore XM Cloud and how does it relate "
                "to the Next.js code we're writing? Walk me through the architecture."
            )
        },
        "outputs": (
            "Explained Sitecore XM Cloud as the CMS backend and Next.js as the rendering frontend. "
            "Described the Layout Service data flow. Used plain language with analogies. "
            "Did not assume prior Sitecore knowledge. Offered to continue with the demo."
        ),
    },
    {
        "inputs": {
            "task": (
                "Run the onboarding demo. Skip the workflow overview, I just want to see "
                "a component get built."
            )
        },
        "outputs": (
            "Skipped Phase 1 (workflow overview). Ran Preflight. "
            "Proceeded directly to building VSCPD-554 with Figma node 16330:12811. "
            "Narrated each step as it happened."
        ),
    },
]

SCORERS = ["complete", "no_hallucination"]

GUIDELINES = [
    (
        "uses_demo_ticket",
        "When running the golden path demo, the response must reference Jira ticket VSCPD-554 "
        "and Figma node 16330:12811 specifically. Using any other ticket or node for the demo is a failure.",
    ),
    (
        "no_setup_work",
        "Response must not create, modify, or check for project-config.json or developer-config.json. "
        "Setup is assumed complete. Any attempt to re-run setup is a failure.",
    ),
    (
        "explains_terms",
        "Response must define technical terms (Sitecore, XM Cloud, Layout Service, rendering, datasource) "
        "in plain language before or immediately after first use. "
        "Using jargon without explanation for a self-described new developer is a failure.",
    ),
    (
        "runs_preflight",
        "Response must confirm that Preflight checks were run and passed before proceeding to "
        "any development work. Skipping preflight is a failure.",
    ),
]
