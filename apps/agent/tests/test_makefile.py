"""Behavioral checks for the repository's canonical Make targets."""

from __future__ import annotations

import os
import re
import shlex
import subprocess
import sys
import tomllib
from pathlib import Path

import pytest


REPOSITORY_ROOT = Path(__file__).resolve().parents[3]


def test_package_metadata_does_not_reference_missing_readme() -> None:
    project = REPOSITORY_ROOT / "apps/agent"
    metadata = tomllib.loads((project / "pyproject.toml").read_text())
    readme = metadata["project"].get("readme")
    if isinstance(readme, dict):
        readme = readme.get("file")
    if readme is not None:
        assert (project / readme).is_file()


@pytest.fixture
def make_environment(tmp_path: Path):
    (tmp_path / "Makefile").write_text((REPOSITORY_ROOT / "Makefile").read_text())
    binary = tmp_path / "bin"
    binary.mkdir()
    docker_log = tmp_path / "docker.log"
    (binary / "docker").write_text(
        f"#!/bin/sh\nprintf '%s\\n' \"$*\" >> {shlex.quote(str(docker_log))}\n"
    )
    (binary / "docker").chmod(0o755)
    # Exercise the installed CLI code without installing a second environment.
    (binary / "uv").write_text(
        "#!/bin/sh\nwhile [ \"$1\" != sage ]; do shift; done\nshift\n"
        f"exec {shlex.quote(sys.executable)} -m sage.cli \"$@\"\n"
    )
    (binary / "uv").chmod(0o755)
    backend = tmp_path / "apps/agent/.venv/bin"
    backend.mkdir(parents=True)
    (backend / "python").symlink_to(sys.executable)
    environment = {
        key: value for key, value in os.environ.items()
        if not key.startswith(("SAGE_", "LANGSMITH_", "OPENAI_", "GEMINI_", "TYPESAFE_"))
        and key not in {"SOLVER_MODEL", "REVIEWER_MODEL", "ENV_FILE", "SANDBOX_IMAGE"}
    }
    environment.update(
        PATH=f"{binary}:{os.environ['PATH']}",
        PYTHONPATH=str(REPOSITORY_ROOT / "apps/agent/src"),
    )
    (tmp_path / "config.env").write_text(
        "OPENAI_API_KEY=private-openai\nGEMINI_API_KEY=private-gemini\n"
        "SAGE_SANDBOX_IMAGE=from-file:test\n"
    )
    return tmp_path, environment, docker_log


@pytest.mark.parametrize("approved", ["true", "1", "yes", "on", " TRUE "])
def test_doctor_uses_python_boolean_validation(make_environment, approved: str) -> None:
    root, environment, docker_log = make_environment
    environment["SAGE_GOOGLE_MODEL_CONTEXT_APPROVED"] = approved
    result = subprocess.run(
        ["make", "doctor", "ENV_FILE=config.env"], cwd=root, env=environment,
        capture_output=True, text=True, timeout=30,
    )
    assert result.returncode == 0, result.stdout + result.stderr
    assert "image inspect from-file:test" in docker_log.read_text()
    assert "private-openai" not in result.stdout + result.stderr


@pytest.mark.parametrize("mode", ["shadow", "on"])
def test_doctor_rejects_enabled_jev_without_key(make_environment, mode: str) -> None:
    root, environment, _ = make_environment
    environment["SAGE_JEV_NAVIGATION_MODE"] = mode
    result = subprocess.run(
        ["make", "doctor", "ENV_FILE=config.env"], cwd=root, env=environment,
        capture_output=True, text=True, timeout=30,
    )
    assert result.returncode != 0
    assert "TYPESAFE_API_KEY" in result.stdout + result.stderr


@pytest.mark.parametrize("settings", [
    {"LANGSMITH_TRACING": " yes ", "LANGSMITH_API_KEY": " "},
    {"LANGSMITH_TRACING": "invalid"},
    {"SAGE_GOOGLE_MODEL_CONTEXT_APPROVED": "false"},
    {"SAGE_MAX_TURNS": "0"},
])
def test_doctor_rejects_same_invalid_configuration_as_solve(make_environment, settings) -> None:
    root, environment, _ = make_environment
    environment.update(settings)
    result = subprocess.run(
        ["make", "doctor", "ENV_FILE=config.env"], cwd=root, env=environment,
        capture_output=True, text=True, timeout=30,
    )
    output = result.stdout + result.stderr
    assert result.returncode != 0
    assert "ERROR:" in output
    assert "private-openai" not in output and "private-gemini" not in output


def test_help_lists_every_supported_target() -> None:
    result = subprocess.run(
        ["make", "help"], cwd=REPOSITORY_ROOT, capture_output=True, text=True, check=True,
    )
    targets = re.findall(r"^([a-z][a-z-]*):", (REPOSITORY_ROOT / "Makefile").read_text(), re.MULTILINE)
    assert all(f"make {target}" in result.stdout for target in targets)


@pytest.mark.parametrize("target", ["doctor", "sandbox-build", "sandbox-smoke", "run-test"])
def test_sandbox_targets_share_environment_and_image_precedence(make_environment, target: str) -> None:
    root, environment, docker_log = make_environment
    (root / "run/repo").mkdir(parents=True)
    environment["SAGE_SANDBOX_IMAGE"] = "from-environment:test"
    result = subprocess.run(
        ["make", target, "ENV_FILE=config.env", "SANDBOX_IMAGE=override:test", "RUN_DIR=run"],
        cwd=root, env=environment, capture_output=True, text=True, timeout=30,
    )
    assert result.returncode == 0, result.stdout + result.stderr
    assert "override:test" in docker_log.read_text()
    assert "from-file:test" not in docker_log.read_text()


def test_run_status_disables_the_git_pager() -> None:
    makefile = (REPOSITORY_ROOT / "Makefile").read_text(encoding="utf-8")
    target = makefile.split("run-status:", 1)[1].split("\nrun-test:", 1)[0]

    assert 'git --no-pager -C "$$run_dir/repo" diff --stat' in target
    assert 'git --no-pager -C "$$run_dir/repo" diff --check' in target


def test_retrieval_build_uses_bound_repository_and_optional_index() -> None:
    makefile = (REPOSITORY_ROOT / "Makefile").read_text(encoding="utf-8")
    target = makefile.split("retrieval-build:", 1)[1].split("\nretrieval-preview:", 1)[0]

    assert 'args=(retrieval build --repo "$(REPO)")' in target
    assert '--index-file "$(INDEX_FILE)"' in target
    assert "LANGSMITH_TRACING=false" in target
    assert "OPENAI_API_KEY" not in target


def test_retrieval_preview_requires_issue_and_explicit_index() -> None:
    makefile = (REPOSITORY_ROOT / "Makefile").read_text(encoding="utf-8")
    target = makefile.split("retrieval-preview:", 1)[1].split("\neval-retrieval:", 1)[0]

    assert "REPO, ISSUE, and INDEX are required" in target
    assert "sage retrieval retrieve" in target
    assert '--repo "$(REPO)"' in target
    assert '--issue-file "$(ISSUE)"' in target
    assert '--index-file "$(INDEX)"' in target
    assert "LANGSMITH_TRACING=false" in target
    assert "OPENAI_API_KEY" not in target


def test_deprecated_legion_make_targets_and_variables_are_absent() -> None:
    makefile = (REPOSITORY_ROOT / "Makefile").read_text(encoding="utf-8")

    for name in ("legion-memory", "legion-retrieve", "legion-solve", "clean-legion-memory"):
        assert f"{name}:" not in makefile
    assert "MEMORY_FILE ?=" not in makefile
    assert "MEMORY ?=" not in makefile


@pytest.mark.parametrize(
    ("target", "directory_name"),
    (
        ("clean-runs", "runs"),
        ("clean-retrieval", "retrieval"),
    ),
)
def test_clean_target_removes_only_contents_and_preserves_parent(
    tmp_path: Path,
    target: str,
    directory_name: str,
) -> None:
    makefile = tmp_path / "Makefile"
    makefile.write_text(
        (REPOSITORY_ROOT / "Makefile").read_text(encoding="utf-8"),
        encoding="utf-8",
    )
    sage_directory = tmp_path / ".sage"
    target_directory = sage_directory / directory_name
    nested_directory = target_directory / "nested"
    nested_directory.mkdir(parents=True)
    (target_directory / ".hidden").write_text("hidden", encoding="utf-8")
    (nested_directory / "artifact").write_text("artifact", encoding="utf-8")
    sibling = sage_directory / "unrelated"
    sibling.mkdir()
    (sibling / "keep").write_text("keep", encoding="utf-8")

    result = subprocess.run(
        ["make", "-f", str(makefile), target],
        cwd=tmp_path,
        check=False,
        capture_output=True,
        text=True,
        timeout=30,
    )

    assert result.returncode == 0, result.stdout + result.stderr
    assert target_directory.is_dir()
    assert list(target_directory.iterdir()) == []
    assert (sibling / "keep").read_text(encoding="utf-8") == "keep"
