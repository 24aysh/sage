import asyncio
from contextvars import ContextVar
import threading

import pytest

from sage.harness.context.run import finish_in_flight, run_blocking


def test_blocking_capabilities_preserve_each_runs_context():
    run_id = ContextVar("test_run_id")
    barrier = threading.Barrier(2)
    loop_thread = threading.get_ident()

    def operation(*, suffix):
        assert threading.get_ident() != loop_thread
        barrier.wait(timeout=3)
        return run_id.get() + suffix

    async def run(value):
        token = run_id.set(value)
        try:
            return await run_blocking(operation, suffix="-done")
        finally:
            run_id.reset(token)

    async def scenario():
        return await asyncio.gather(run("first"), run("second"))

    assert asyncio.run(scenario()) == ["first-done", "second-done"]


@pytest.mark.parametrize("worker_fails", [False, True])
def test_repeated_cancellation_drains_worker_and_preserves_cancellation(worker_fails):
    release = threading.Event()
    finished = threading.Event()

    async def scenario():
        started = asyncio.Event()
        loop = asyncio.get_running_loop()

        def operation():
            loop.call_soon_threadsafe(started.set)
            assert release.wait(3)
            finished.set()
            if worker_fails:
                raise ValueError("worker failed")
            return "done"

        task = asyncio.create_task(run_blocking(operation))
        try:
            await asyncio.wait_for(started.wait(), 2)
            for _ in range(2):
                task.cancel("caller cancelled")
                done, _ = await asyncio.wait({task}, timeout=0.02)
                assert not done
            release.set()
            with pytest.raises(asyncio.CancelledError, match="caller cancelled"):
                await task
            assert finished.is_set()
        finally:
            release.set()
            await asyncio.gather(task, return_exceptions=True)

    asyncio.run(scenario())


def test_operation_errors_and_self_cancellation_propagate():
    async def scenario():
        def fail():
            raise ValueError("operation failed")

        async def cancel():
            raise asyncio.CancelledError("operation cancelled")

        with pytest.raises(ValueError, match="operation failed"):
            await run_blocking(fail)
        with pytest.raises(asyncio.CancelledError):
            await finish_in_flight(cancel())

    asyncio.run(scenario())
