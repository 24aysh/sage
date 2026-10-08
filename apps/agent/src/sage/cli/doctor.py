"""Local prerequisite diagnostics using the solve's configuration boundary."""

from __future__ import annotations

import argparse
import shutil
import subprocess
import sys

from sage.config import Settings
from sage.errors import ConfigurationError


def add_parser(subparsers: argparse._SubParsersAction) -> None:
    parser = subparsers.add_parser("doctor", help="Check local solve prerequisites without API calls.")
    parser.add_argument("--sandbox-image")
    parser.add_argument("--debug", action="store_true")
    parser.set_defaults(handler=_run_doctor)


def _run_doctor(arguments: argparse.Namespace) -> int:
    status = 0
    settings = None
    try:
        settings = Settings.from_env()
        print("OK: solve configuration is valid (credential values hidden).")
        print(f"OK: Jev mode is {settings.jev.mode}; LangSmith tracing is {settings.langsmith_tracing}.")
    except ConfigurationError as error:
        print(f"ERROR: {error}", file=sys.stderr)
        status = 1

    for tool in ("git", "uv", "docker"):
        if path := shutil.which(tool):
            print(f"OK: {tool} -> {path}")
        else:
            print(f"ERROR: {tool} is not installed or is not on PATH.", file=sys.stderr)
            status = 1

    try:
        check_docker_command(
            ["docker", "info", "--format", "{{.ServerVersion}}"],
            failure_message="Docker daemon is not reachable.",
        )
        print("OK: Docker daemon is reachable.")
        if settings is not None:
            image = arguments.sandbox_image or settings.sandbox_image
            check_docker_command(
                ["docker", "image", "inspect", image],
                failure_message=f"Sandbox image is missing ({image}). Run 'make sandbox-build'.",
            )
            print(f"OK: sandbox image exists ({image}).")
    except ConfigurationError as error:
        print(f"ERROR: {error}", file=sys.stderr)
        status = 1
    return status


def check_docker_command(command: list[str], *, failure_message: str) -> None:
    """Bound Docker probes shared by diagnostics and the local solve entrypoint."""
    try:
        result = subprocess.run(
            command, check=False, capture_output=True, text=True, timeout=10,
        )
    except (OSError, subprocess.TimeoutExpired) as error:
        raise ConfigurationError(failure_message) from error
    if result.returncode != 0:
        raise ConfigurationError(failure_message)
