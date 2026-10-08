import asyncio
import pytest
from types import SimpleNamespace

from sage.agents.reviewer import ReviewerAgent
from sage.agents.solver import SolverAgent
from sage.composition import build_retrieval_service, build_orchestrator, build_solve_runner
from sage.config import JevSettings, Settings
from sage.errors import ConfigurationError
from sage.harness.retrieval.service import RepositoryRetrievalService
from sage.orchestration.solve import SolveOrchestrator


@pytest.mark.parametrize("custom", [False, True])
def test_runner_binds_lazy_run_scoped_infrastructure(monkeypatch, settings, tmp_path, custom):
    from sage import composition

    constructed = []
    prepared = SimpleNamespace(workspace_dir=tmp_path)
    sandbox, repository = object(), object()

    def docker(**kwargs):
        assert kwargs == {"prepared_run": prepared, "settings": settings}
        constructed.append("sandbox")
        return sandbox

    def repo(**kwargs):
        assert kwargs == {"workspace_root": tmp_path, "sandbox": sandbox, "settings": settings}
        constructed.append("repository")
        return repository

    async def workflow(request, engine, config, *, sandbox_factory, repository_factory, **kwargs):
        assert config is settings
        actual_sandbox = sandbox_factory(prepared, config)
        assert repository_factory(prepared, actual_sandbox, config) is repository
        return kwargs

    monkeypatch.setattr(composition, "DockerSandbox", docker)
    monkeypatch.setattr(composition, "Repository", repo)
    monkeypatch.setattr(composition, "solve_issue", workflow)
    overrides = {}
    if custom:
        overrides = {
            "sandbox_factory": lambda *_: sandbox,
            "repository_factory": lambda *_: repository,
        }
    runner = build_solve_runner(**overrides)
    assert not constructed
    callback, retrieval = object(), object()
    assert asyncio.run(runner(object(), object(), settings,
        on_interrupted=callback, retrieval_service=retrieval)) == {
            "on_interrupted": callback, "retrieval_service": retrieval,
        }
    assert constructed == ([] if custom else ["sandbox", "repository"])


def test_composition_builds_the_single_solve_architecture() -> None:
    orchestrator = build_orchestrator(
        Settings(
            openai_api_key="openai-test",
            gemini_api_key="gemini-test",
            solver_model="solver-model",
            reviewer_model="reviewer-model",
        )
    )

    assert isinstance(orchestrator, SolveOrchestrator)
    assert orchestrator._relevance_filter_factory is None
    assert isinstance(orchestrator._solver, SolverAgent)
    assert isinstance(orchestrator._reviewer, ReviewerAgent)
    assert (
        orchestrator._reviewer_provider.provider_name,
        orchestrator._reviewer_provider.model_name,
    ) == ("google", "reviewer-model")


def test_composition_refuses_rejected_google_context_use() -> None:
    with pytest.raises(ConfigurationError, match="not acknowledged"):
        build_orchestrator(
            Settings(
                openai_api_key="openai-test",
                gemini_api_key="gemini-test",
                google_model_context_approved=False,
            )
        )


def test_composition_builds_retrieval_without_provider_credentials(tmp_path) -> None:
    service = build_retrieval_service(data_root=tmp_path)

    assert isinstance(service, RepositoryRetrievalService)
    assert service._data_root == tmp_path


@pytest.mark.parametrize("mode,log_input,expected", [
    ("off", True, None), ("shadow", True, False), ("on", True, True), ("on", False, False),
])
def test_composition_only_logs_inputs_when_on_and_allowed(monkeypatch, settings, mode, log_input, expected):
    providers = []
    monkeypatch.setattr("sage.composition.TypeSafeProvider", lambda **kw: providers.append(kw))
    monkeypatch.setattr("sage.composition.RelevanceFilter", lambda **kw: kw)
    config = settings.model_copy(update={"gemini_api_key": "gemini-test",
        "jev": JevSettings(mode=mode, api_key="test", log_input=log_input)})
    orchestrator = build_orchestrator(config)
    if mode == "off":
        assert orchestrator._relevance_filter_factory is None
        assert not providers
    else:
        context = SimpleNamespace(prepared_run=SimpleNamespace(run_id="run-1"))
        orchestrator._relevance_filter_factory("run-1")
        assert providers[0]["log_input"] is expected
        assert providers[0]["run_id"] == "run-1"
