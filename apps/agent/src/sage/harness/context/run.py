"""Run-scoped dependencies and ownership of in-flight capability work."""

from __future__ import annotations

import asyncio
from collections.abc import Awaitable, Callable
from contextvars import copy_context
from dataclasses import dataclass
from functools import partial
from pathlib import Path
from typing import TYPE_CHECKING, Any, ParamSpec, Protocol, TypeVar

from sage.domain.solve import AgentFinalOutput, PreparedRun

if TYPE_CHECKING:
    from sage.artifacts.store import RunArtifacts
    from sage.config import Settings
    from sage.harness.retrieval.session import RetrievalSession
    from sage.repository.service import Repository

Parameters = ParamSpec("Parameters")
Result = TypeVar("Result")


async def finish_in_flight(operation: Awaitable[Result]) -> Result:
    """Drain an already-started capability before propagating caller cancellation.

    Cancelling an executor future cannot stop its thread. Returning early would
    let that thread use resources after workflow cleanup. Operations must retain
    their own timeouts; repeated cancellation must not bypass this ownership.
    Model calls should remain directly cancellable and do not use this boundary.
    """
    future = asyncio.ensure_future(operation)
    try:
        return await asyncio.shield(future)
    except asyncio.CancelledError:
        while not future.done():
            try:
                await asyncio.shield(future)
            except asyncio.CancelledError:
                continue
            except BaseException:
                # Consume worker failures below, preserving the caller's cancellation.
                break
        if not future.cancelled():
            future.exception()
        raise


async def run_blocking(
    operation: Callable[Parameters, Result],
    *args: Parameters.args,
    **kwargs: Parameters.kwargs,
) -> Result:
    """Run a synchronous capability off-loop with trace context and safe cleanup."""
    future = asyncio.get_running_loop().run_in_executor(
        None, copy_context().run, partial(operation, *args, **kwargs),
    )
    return await finish_in_flight(future)


@dataclass(frozen=True)
class SolveContext:
    """Trusted controller state available to agents and capabilities."""

    prepared_run: PreparedRun
    repository: Repository
    settings: Settings
    artifacts: RunArtifacts
    retrieval: RetrievalSession | None = None


class SolveEngine(Protocol):
    """Narrow workflow boundary implemented by the solve orchestrator."""

    async def solve(
        self,
        *,
        issue_text: str,
        context: SolveContext,
    ) -> AgentFinalOutput:
        """Inspect and modify one prepared repository for an Issue."""
        ...


class RepositoryContext(Protocol):
    """Current repository capabilities available to read tool bindings."""

    repository: Repository


class SolverContext(RepositoryContext, Protocol):
    """Run-scoped capabilities needed by the Solver role."""

    prepared_run: PreparedRun
    settings: Settings
    retrieval: SolverRetrievalSession | None


class SolverRetrievalSession(Protocol):
    """Narrow run-scoped retrieval surface consumed by Solver tool binding."""

    service: Any
    repo_root: Path
    index_file: Path
    tools_enabled: bool

    def enrich(self, **arguments: Any) -> str: ...
    def begin_session(self, *, initial_visible: bool) -> str: ...
    def invalidate(self, *paths: str) -> None: ...
    def record_schemas(self, characters: int) -> None: ...
    def filter_response(self, result: dict[str, object]) -> dict[str, object]: ...

    def record_tool_call(
        self,
        tool_name: str,
        result: dict[str, object],
        duration_ms: float,
    ) -> None: ...
