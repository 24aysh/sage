"""Resource lifecycle for one local Issue solve."""

from __future__ import annotations

import asyncio
import logging
from time import perf_counter
from collections.abc import Awaitable, Callable
from typing import Protocol

from sage.artifacts.store import RunArtifacts
from sage.config import Settings
from sage.domain.retrieval import RetrievalRunArtifact
from sage.domain.solve import PreparedRun, SolveOutcome, SolveRequest, SolveResult
from sage.errors import ArtifactError, WorkspaceError
from sage.harness.retrieval.service import RepositoryRetrievalService
from sage.harness.retrieval.session import RetrievalSession
from sage.harness.retrieval.preparation import prepare_retrieval
from sage.observability import log_retrieval
from sage.harness.context.run import SolveContext, SolveEngine, run_blocking
from sage.repository.service import Repository
from sage.repository.workspace import prepare_run
from sage.sandbox.base import Sandbox
from sage.verification.preflight import verification_environment_preflight

logger = logging.getLogger(__name__)

SandboxFactory = Callable[[PreparedRun, Settings], Sandbox]
RepositoryFactory = Callable[[PreparedRun, Sandbox, Settings], Repository]
RetrievalServiceFactory = Callable[[], RepositoryRetrievalService]


class SolveRunner(Protocol):
    """A workflow with infrastructure factories supplied by its caller."""

    def __call__(
        self,
        request: SolveRequest,
        orchestrator: SolveEngine,
        settings: Settings,
        *,
        retrieval_service: RepositoryRetrievalService | None = None,
        on_interrupted: Callable[[SolveResult], None] | None = None,
    ) -> Awaitable[SolveResult]: ...


async def solve_issue(
    request: SolveRequest,
    orchestrator: SolveEngine,
    settings: Settings,
    *,
    sandbox_factory: SandboxFactory,
    repository_factory: RepositoryFactory,
    artifacts: RunArtifacts | None = None,
    retrieval_service: RepositoryRetrievalService | None = None,
    on_interrupted: Callable[[SolveResult], None] | None = None,
) -> SolveResult:
    """Execute one issue solve while guaranteeing sandbox cleanup."""
    workflow_started = perf_counter()
    effective_settings = settings
    if request.sandbox_image:
        effective_settings = settings.model_copy(
            update={"sandbox_image": request.sandbox_image}
        )

    issue_text = await run_blocking(_read_issue, request)
    prepared = await run_blocking(prepare_run, request, effective_settings)
    run_artifacts = artifacts or RunArtifacts(prepared.run_dir)
    run_artifacts.initialize(
        request=request,
        prepared_run=prepared,
        issue_text=issue_text,
        settings=effective_settings,
    )

    retrieval_session: RetrievalSession | None = None
    retrieval_artifact: RetrievalRunArtifact | None = None
    sandbox: Sandbox | None = None
    primary_error: BaseException | None = None
    try:
        sandbox = sandbox_factory(prepared, effective_settings)
        await run_blocking(sandbox.start)
        if effective_settings.verification_preflight:
            try:
                report = await run_blocking(
                    verification_environment_preflight, sandbox, effective_settings,
                )
            except WorkspaceError as error:
                run_artifacts.write_verification_preflight(
                    {"status": "unavailable", "reason": str(error), "model_calls_started": False})
                raise
            run_artifacts.write_verification_preflight(report)
            logger.info("Verification environment preflight: ready (tooling only; tests not executed)")
        if request.index_file is not None:
            def initialize_retrieval() -> None:
                nonlocal retrieval_session, retrieval_artifact
                # Retain ownership even if cancellation arrives before the await returns.
                retrieval_session, retrieval_artifact = prepare_retrieval(
                    request=request,
                    prepared=prepared,
                    issue_text=issue_text,
                    service=retrieval_service,
                    context_chars=(50_000 if effective_settings.jev.mode != "off"
                                   else effective_settings.retrieval_initial_context_chars),
                )

            await run_blocking(initialize_retrieval)
            run_artifacts.write_retrieval(retrieval_artifact)
            if effective_settings.jev.mode == "off" or retrieval_session is None:
                log_retrieval(logger, retrieval_artifact)

        repository = repository_factory(prepared, sandbox, effective_settings)
        context = SolveContext(
            prepared_run=prepared,
            repository=repository,
            settings=effective_settings,
            artifacts=run_artifacts,
            retrieval=retrieval_session,
        )
        final_output = await orchestrator.solve(issue_text=issue_text, context=context)
        diff = await run_blocking(repository.get_complete_diff)
        changed_files = await run_blocking(repository.get_changed_files)
        outcome = final_output.outcome
        if outcome is SolveOutcome.COMPLETED and (not diff.strip() or not changed_files):
            raise WorkspaceError(
                "Completed result does not contain an authoritative candidate."
            )
        if outcome is SolveOutcome.NO_CHANGE and (diff.strip() or changed_files):
            raise WorkspaceError("No-change result contains repository changes.")
        result = SolveResult(
            run_id=prepared.run_id,
            base_sha=prepared.base_sha,
            summary=final_output.summary,
            remaining_uncertainty=final_output.remaining_uncertainty,
            changed_files=changed_files,
            diff=diff,
            run_dir=prepared.run_dir,
            workspace_dir=prepared.workspace_dir,
            outcome=outcome,
            provenance=final_output.provenance,
            retrieval=(
                retrieval_session.artifact() if retrieval_session else retrieval_artifact
            ),
        )
        run_artifacts.write_result(final_output=final_output, result=result)
        logger.info("agent run completed", extra={"run_id": prepared.run_id})
    except (asyncio.CancelledError, KeyboardInterrupt) as error:
        primary_error = error
        # Report before workflow cleanup; no Git inspection or model work after interruption.
        partial = SolveResult(run_id=prepared.run_id, base_sha=prepared.base_sha,
            summary="Interrupted; candidate changes have not been finalized or verified.",
            remaining_uncertainty=[], changed_files=[], diff="", run_dir=prepared.run_dir,
            workspace_dir=prepared.workspace_dir, outcome=SolveOutcome.INTERRUPTED,
            provenance=run_artifacts.latest_usage,
            retrieval=retrieval_session.artifact() if retrieval_session else retrieval_artifact,
            workflow_duration_ms=(perf_counter() - workflow_started) * 1000)
        try:
            run_artifacts.write_interrupted(partial)
        except ArtifactError:
            logger.warning("Unable to persist interruption summary; reporting available in-memory usage.")
        if on_interrupted is not None:
            on_interrupted(partial)
        raise
    except BaseException as error:
        primary_error = error
        raise
    finally:
        duration_ms = await run_blocking(
            _finalize_run,
            sandbox=sandbox,
            retrieval=retrieval_session,
            artifacts=run_artifacts,
            started=workflow_started,
            primary_error=primary_error,
        )
    return result.model_copy(update={"workflow_duration_ms": duration_ms})


def _finalize_run(
    *,
    sandbox: Sandbox | None,
    retrieval: RetrievalSession | None,
    artifacts: RunArtifacts,
    started: float,
    primary_error: BaseException | None,
) -> float:
    """Attempt every finalizer without replacing the original failure/cancellation."""
    failure = primary_error

    def attempt(label: str, operation: Callable[[], object]) -> None:
        nonlocal failure
        try:
            operation()
        except Exception as error:
            # Cleanup is best effort after a failure; on success it must still fail closed.
            logger.warning("Run cleanup failed during %s (%s).", label, type(error).__name__)
            if failure is None:
                failure = error

    if sandbox is not None:
        attempt("sandbox stop", sandbox.stop)
    if retrieval is not None:
        attempt("retrieval persistence", lambda: artifacts.write_retrieval(retrieval.artifact()))
        attempt("retrieval close", retrieval.close)
    duration_ms = (perf_counter() - started) * 1000
    attempt("workflow timing", lambda: artifacts.write_workflow_timing(duration_ms))
    if primary_error is None and failure is not None:
        raise failure
    return duration_ms


def _read_issue(request: SolveRequest) -> str:
    try:
        return request.issue_path.read_text(encoding="utf-8")
    except (OSError, UnicodeDecodeError) as error:
        raise WorkspaceError(f"Unable to read issue file: {request.issue_path}") from error
