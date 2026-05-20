from __future__ import annotations

import os

import mlflow
from mlflow.tracking import MlflowClient


DEFAULT_TRACKING_URI = os.environ.get("MLFLOW_TRACKING_URI", "http://127.0.0.1:5000")
EXPERIMENT_PREFIX = "copilot-agents"


def normalize_agent_name(agent_name: str) -> str:
    return agent_name.lower().strip().replace(" ", "_") or "generic_agent"


def build_experiment_name(agent_name: str) -> str:
    return f"{EXPERIMENT_PREFIX}/{normalize_agent_name(agent_name)}"


def initialize_tracking(agent_name: str, tracking_uri: str | None = None) -> str:
    experiment_name = build_experiment_name(agent_name)
    resolved_tracking_uri = tracking_uri or DEFAULT_TRACKING_URI
    mlflow.set_tracking_uri(resolved_tracking_uri)

    client = MlflowClient(tracking_uri=resolved_tracking_uri)
    experiment = client.get_experiment_by_name(experiment_name)
    if experiment and experiment.lifecycle_stage == "deleted":
        client.restore_experiment(experiment.experiment_id)

    mlflow.set_experiment(experiment_name)
    return experiment_name


def get_client(agent_name: str | None = None, tracking_uri: str | None = None) -> MlflowClient:
    mlflow.set_tracking_uri(tracking_uri or DEFAULT_TRACKING_URI)
    if agent_name:
        initialize_tracking(agent_name, tracking_uri=tracking_uri)
    return MlflowClient()