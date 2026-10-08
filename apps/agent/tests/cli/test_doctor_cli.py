"""Bounded local diagnostics without a live Docker or provider connection."""

import subprocess

import pytest

from sage.cli import doctor
from sage.cli.app import main


@pytest.mark.parametrize("failure", ["unreachable", "timeout", "missing"])
def test_doctor_reports_docker_failures_without_traceback(monkeypatch, capsys, failure):
    monkeypatch.setattr(doctor.Settings, "from_env", lambda: doctor.Settings(openai_api_key="test"))
    monkeypatch.setattr(doctor.shutil, "which", lambda tool: f"/bin/{tool}")
    monkeypatch.setenv("LANGSMITH_TRACING", "false")

    def run(command, **kwargs):
        assert kwargs["timeout"] == 10
        if failure == "timeout":
            raise subprocess.TimeoutExpired(command, kwargs["timeout"])
        if failure == "missing":
            raise FileNotFoundError()
        return subprocess.CompletedProcess(command, 1, stdout="", stderr="")

    monkeypatch.setattr(doctor.subprocess, "run", run)
    assert main(["doctor"]) == 1
    output = capsys.readouterr()
    assert "Docker daemon is not reachable" in output.err
    assert "Traceback" not in output.err
