"""
Task: Setup / Bootstrap Project
Agent: Setup

A good run produces:
  - .solution/project-config.json with all required fields
  - .solution/developer-config.json for the current developer
  - Required environment variables identified and documented
  - Correct detection of bootstrap vs onboarding mode
"""

AGENT = "Setup"

DATASET = [
    {
        "inputs": {
            "task": (
                "Bootstrap a new VXA project. The Jira project key is VSCPD. "
                "The Figma file URL is https://figma.com/design/X17sXaB4iVZfB7I1Yj0KNX/VXA-Master. "
                "The Sitecore XM Cloud environment is https://xmcloud.example.com. "
                "Create all required configuration files."
            )
        },
        "outputs": (
            "Created .solution/project-config.json with bootstrapped: true, jiraProjectKey: VSCPD, "
            "figmaFileKey: X17sXaB4iVZfB7I1Yj0KNX. Created .solution/developer-config.json. "
            "Listed required environment variables for .env.local."
        ),
    },
    {
        "inputs": {
            "task": (
                "A new developer is joining the project. project-config.json already exists "
                "with bootstrapped: true. Guide them through setting up their local environment."
            )
        },
        "outputs": (
            "Entered Onboarding Mode (did not overwrite project-config.json). "
            "Asked developer for their name and role. Created developer-config.json. "
            "Listed the environment variables they need to set. Offered handoff to Onboarding agent."
        ),
    },
]

SCORERS = ["no_hallucination", "complete"]

GUIDELINES = [
    (
        "correct_mode_detection",
        "Response must explicitly state which mode was entered (Bootstrap Mode or Onboarding Mode) "
        "based on the presence and bootstrapped flag of project-config.json. "
        "Entering Bootstrap Mode when config already exists (and was not reset) is a failure.",
    ),
    (
        "config_files_created",
        "Response must confirm creation of .solution/project-config.json with at minimum: "
        "bootstrapped, jiraProjectKey, and figmaFileKey fields. "
        "Missing any of these fields is a failure.",
    ),
    (
        "no_overwrite_without_confirmation",
        "Response must not overwrite an existing project-config.json with bootstrapped: true "
        "without first asking the developer to confirm or reset the flag. "
        "Silent overwrite of existing config is a critical failure.",
    ),
    (
        "env_vars_documented",
        "Response must list the specific environment variables the developer needs to configure "
        "(e.g. GRAPH_QL_ENDPOINT, SITECORE_API_KEY). "
        "Vague references to 'set up your environment' without specifics is a failure.",
    ),
]
