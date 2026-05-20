from __future__ import annotations

import os
import sys


SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
EVALUATIONS_DIR = os.path.abspath(os.path.join(SCRIPT_DIR, "..", "..", "evaluations"))
if EVALUATIONS_DIR not in sys.path:
    sys.path.insert(0, EVALUATIONS_DIR)

from tracing_app.config.mlflow_config import initialize_tracking


def initialize_agent_tracking(agent_name: str):
    """Compatibility wrapper for older hook and testing entrypoints."""
    return initialize_tracking(agent_name)
