SHELL := /bin/bash

.DEFAULT_GOAL := help

ROOT_DIR := $(abspath $(dir $(lastword $(MAKEFILE_LIST))))
AGENT_PROJECT := apps/agent
WEB_PROJECT := apps/web
DEFAULT_SANDBOX_IMAGE := sage-sandbox:v2

ENV_FILE ?= .env
ENV_PATH = $(if $(filter /%,$(ENV_FILE)),$(ENV_FILE),$(ROOT_DIR)/$(ENV_FILE))
SANDBOX_IMAGE ?=
REPO ?=
INDEX_FILE ?=
INDEX ?=
ISSUE ?=
ISSUE_COUNT ?=
GRAPH ?=
BASE_REF ?= HEAD
RUN_DIR ?=
PATCH ?=
OUTPUT_DIR ?=
ISSUE_NUMBER ?= 17
TEST_COMMAND ?= python3 -m unittest discover -v

# Recipes load shell-format configuration only when they need operator settings.
LOAD_ENV = if [[ -f "$(ENV_PATH)" ]]; then set -a; source "$(ENV_PATH)"; set +a; fi
SANDBOX_CONFIG = $(LOAD_ENV); image="$(SANDBOX_IMAGE)"; \
	if [[ -z "$$image" ]]; then image="$${SAGE_SANDBOX_IMAGE:-$(DEFAULT_SANDBOX_IMAGE)}"; fi
REQUIRE_DOCKER = command -v docker >/dev/null 2>&1 || { echo "ERROR: Docker is not installed." >&2; exit 1; }; \
	docker info >/dev/null 2>&1 || { echo "ERROR: Docker daemon is not reachable." >&2; exit 1; }

.PHONY: help env setup bootstrap github-smoke doctor github-doctor sandbox-build \
	sandbox-smoke test github-test github-event-check actions-check \
	compile check graph retrieval-build retrieval-preview \
	eval-retrieval \
	run-status run-test \
	clean-runs clean-retrieval \
	web-install web-dev web-build web-start

help: ## Show the available commands and variables.
	@printf '%s\n' 'Sage helper commands' ''
	@awk 'BEGIN {FS = ":.*## "} /^[a-z][a-z-]*:.*## / {printf "  make %-19s %s\n", $$1, $$2}' "$(ROOT_DIR)/Makefile"
	@printf '%s\n' '' \
		'Arguments: REPO=... ISSUE=... INDEX_FILE=... INDEX=... GRAPH=... ISSUE_COUNT=N' \
		'           RUN_DIR=... PATCH=... OUTPUT_DIR=... EVENT=... ISSUE_NUMBER=17' \
		'Overrides: ENV_FILE=.env BASE_REF=HEAD SANDBOX_IMAGE=custom:tag' \
		'           TEST_COMMAND="python3 -m unittest discover -v"' \
		'' 'See docs/testing.md for command examples and configuration.'

env: ## Create a local configuration file without overwriting an existing one.
	@set -euo pipefail; \
	cd "$(ROOT_DIR)"; \
	if [[ -e "$(ENV_PATH)" ]]; then \
		echo "Configuration already exists: $(ENV_PATH)"; \
		echo "No file was changed."; \
	else \
		cp .env.example "$(ENV_PATH)"; \
		echo "Created $(ENV_PATH)"; \
		echo "Next: add OPENAI_API_KEY and GEMINI_API_KEY, then run 'make bootstrap'."; \
	fi

setup: ## Install the locked backend environment.
	@set -euo pipefail; \
	command -v uv >/dev/null 2>&1 || { echo "ERROR: uv is not installed. See docs/testing.md." >&2; exit 1; }; \
	cd "$(ROOT_DIR)"; \
	uv sync --project "$(AGENT_PROJECT)"

bootstrap: ## Perform the complete one-time setup in order.
	@$(MAKE) --no-print-directory setup
	@$(MAKE) --no-print-directory sandbox-build
	@$(MAKE) --no-print-directory sandbox-smoke
	@$(MAKE) --no-print-directory doctor

github-smoke: ## Exercise production publication locally without model or network calls.
	@set -euo pipefail; \
	cd "$(ROOT_DIR)"; \
	if [[ -n "$(REPO)" || -n "$(PATCH)" ]]; then \
		if [[ -z "$(REPO)" || -z "$(PATCH)" ]]; then \
			echo "ERROR: REPO and PATCH must be provided together." >&2; \
			echo "Use: make github-smoke REPO=/absolute/repo PATCH=/absolute/diff.patch BASE_REF=<sha>" >&2; \
			exit 1; \
		fi; \
		[[ -d "$(REPO)" ]] || { echo "ERROR: repository path does not exist: $(REPO)" >&2; exit 1; }; \
		[[ -f "$(PATCH)" ]] || { echo "ERROR: patch file does not exist: $(PATCH)" >&2; exit 1; }; \
	fi; \
	args=(github publication-smoke --base-ref "$(BASE_REF)" --issue-number "$(ISSUE_NUMBER)"); \
	if [[ -n "$(REPO)" ]]; then \
		args+=(--repo "$(REPO)" --patch-file "$(PATCH)"); \
	fi; \
	if [[ -n "$(OUTPUT_DIR)" ]]; then \
		args+=(--output-dir "$(OUTPUT_DIR)"); \
	fi; \
	env LANGSMITH_TRACING=false UV_CACHE_DIR=/tmp/sage-publication-smoke-uv-cache \
		uv run --project "$(AGENT_PROJECT)" sage "$${args[@]}"

doctor: ## Check tools, Docker, image, and typed solve configuration without API calls.
	@set -euo pipefail; \
	cd "$(ROOT_DIR)"; \
	$(SANDBOX_CONFIG); \
	command -v uv >/dev/null 2>&1 || { echo "ERROR: uv is not installed. Run 'make setup'." >&2; exit 1; }; \
	[[ -x "$(AGENT_PROJECT)/.venv/bin/python" ]] || { echo "ERROR: backend environment is missing. Run 'make setup'." >&2; exit 1; }; \
	uv run --no-sync --project "$(AGENT_PROJECT)" sage doctor --sandbox-image "$$image"

sandbox-build: ## Build the default or configured sandbox image.
	@set -euo pipefail; \
	cd "$(ROOT_DIR)"; \
	$(REQUIRE_DOCKER); \
	$(SANDBOX_CONFIG); \
	echo "Building sandbox image: $$image"; \
	docker build --tag "$$image" --file docker/sandbox/Dockerfile .

sandbox-smoke: ## Start a disposable sandbox and verify its required tools.
	@set -euo pipefail; \
	cd "$(ROOT_DIR)"; \
	$(REQUIRE_DOCKER); \
	$(SANDBOX_CONFIG); \
	docker image inspect "$$image" >/dev/null 2>&1 || { echo "ERROR: sandbox image is missing ($$image). Run 'make sandbox-build'." >&2; exit 1; }; \
	docker run --rm \
		--network none \
		--cpus 1 \
		--memory 1g \
		--pids-limit 128 \
		--cap-drop ALL \
		--security-opt no-new-privileges \
		"$$image" \
		bash -lc 'git --version && python3 --version && pytest --version && python3 -m pytest --version && node --version && npm --version && node --eval "const test = require(\"node:test\"); test(\"sandbox node test runner\", () => {});" && rg --version'

test: ## Run deterministic unit tests (no API call required).
	@cd "$(ROOT_DIR)" && LANGSMITH_TRACING=false uv run --project "$(AGENT_PROJECT)" --group eval \
		pytest -c "$(AGENT_PROJECT)/pyproject.toml" "$(AGENT_PROJECT)/tests"

github-test: ## Run deterministic GitHub integration tests (no live API/model call).
	@cd "$(ROOT_DIR)" && LANGSMITH_TRACING=false uv run --project "$(AGENT_PROJECT)" \
		pytest -c "$(AGENT_PROJECT)/pyproject.toml" \
		"$(AGENT_PROJECT)/tests/integrations/github" \
		"$(AGENT_PROJECT)/tests/workflows/test_github.py" \
		"$(AGENT_PROJECT)/tests/test_cli.py" \
		"$(AGENT_PROJECT)/tests/cli"

github-event-check: ## Parse and classify a local event fixture without API/model calls.
	@set -euo pipefail; \
	if [[ -z "$(EVENT)" ]]; then \
		echo "ERROR: EVENT is required. Example: make github-event-check EVENT=apps/agent/tests/fixtures/github/issue_solve.json" >&2; \
		exit 1; \
	fi; \
	cd "$(ROOT_DIR)"; \
	uv run --project "$(AGENT_PROJECT)" sage github event-check --event-file "$(EVENT)"

actions-check: ## Validate composite action/workflow syntax and security invariants.
	@cd "$(ROOT_DIR)" && uv run --project "$(AGENT_PROJECT)" \
		pytest -c "$(AGENT_PROJECT)/pyproject.toml" \
		"$(AGENT_PROJECT)/tests/actions"

github-doctor: ## Diagnose the installed GitHub workflow without printing secrets.
	@cd "$(ROOT_DIR)" && uv run --project "$(AGENT_PROJECT)" \
		python -m sage.integrations.github.doctor

compile: ## Compile all backend Python modules.
	@cd "$(ROOT_DIR)" && uv run --project "$(AGENT_PROJECT)" python -m compileall -q "$(AGENT_PROJECT)/src"

web-install: ## Install the locked web frontend dependencies.
	@cd "$(ROOT_DIR)/$(WEB_PROJECT)" && npm ci

web-dev: ## Run the web frontend dev server on http://localhost:3000.
	@cd "$(ROOT_DIR)/$(WEB_PROJECT)" && npm run dev

web-build: ## Type-check and build the production web frontend.
	@cd "$(ROOT_DIR)/$(WEB_PROJECT)" && npm run typecheck && npm run build

web-start: ## Serve the production web build on http://localhost:3000.
	@cd "$(ROOT_DIR)/$(WEB_PROJECT)" && npm run start

check: ## Run all deterministic backend checks.
	@$(MAKE) --no-print-directory test
	@$(MAKE) --no-print-directory compile

graph: ## Print Mermaid generated from the shared LangGraph tool loop.
	@cd "$(ROOT_DIR)" && LANGSMITH_TRACING=false uv run --project "$(AGENT_PROJECT)" \
		pytest -c "$(AGENT_PROJECT)/pyproject.toml" -q -s \
		"$(AGENT_PROJECT)/tests/agents/test_loop.py::test_compiled_graph_renders_expected_mermaid"

clean-runs: ## Delete run contents while preserving .sage/runs.
	@set -euo pipefail; \
	directory="$(ROOT_DIR)/.sage/runs"; \
	mkdir -p "$$directory"; \
	find "$$directory" -mindepth 1 -delete; \
	echo "Cleared $$directory (directory preserved)."

clean-retrieval: ## Delete index contents while preserving .sage/retrieval.
	@set -euo pipefail; \
	directory="$(ROOT_DIR)/.sage/retrieval"; \
	mkdir -p "$$directory"; \
	find "$$directory" -mindepth 1 -delete; \
	echo "Cleared $$directory (directory preserved)."

retrieval-build: ## Build or update the repository index for REPO; INDEX_FILE is optional.
	@set -euo pipefail; \
	cd "$(ROOT_DIR)"; \
	if [[ -z "$(REPO)" ]]; then \
		echo "ERROR: REPO is required. Use an absolute path to a Git repository." >&2; \
		exit 1; \
	fi; \
	[[ -d "$(REPO)" ]] || { echo "ERROR: repository path does not exist: $(REPO)" >&2; exit 1; }; \
	args=(retrieval build --repo "$(REPO)"); \
	$(LOAD_ENV); \
	if [[ -n "$(INDEX_FILE)" ]]; then args+=(--index-file "$(INDEX_FILE)"); fi; \
	env LANGSMITH_TRACING=false UV_CACHE_DIR=/tmp/sage-retrieval-uv-cache \
		uv run --project "$(AGENT_PROJECT)" sage "$${args[@]}"

retrieval-preview: ## Preview Issue context; log Jev-retained files and discard counts.
	@set -euo pipefail; \
	cd "$(ROOT_DIR)"; \
	if [[ -z "$(REPO)" || -z "$(ISSUE)" || -z "$(INDEX)" ]]; then \
		echo "ERROR: REPO, ISSUE, and INDEX are required." >&2; \
		echo "Use: make retrieval-preview REPO=/absolute/repo ISSUE=/absolute/issue.md INDEX=/absolute/graph.sqlite3" >&2; \
		exit 1; \
	fi; \
	[[ -d "$(REPO)" ]] || { echo "ERROR: repository path does not exist: $(REPO)" >&2; exit 1; }; \
	[[ -f "$(ISSUE)" ]] || { echo "ERROR: issue file does not exist: $(ISSUE)" >&2; exit 1; }; \
	$(LOAD_ENV); \
	env LANGSMITH_TRACING=false UV_CACHE_DIR=/tmp/sage-retrieval-uv-cache \
		uv run --project "$(AGENT_PROJECT)" sage retrieval retrieve \
		--repo "$(REPO)" --issue-file "$(ISSUE)" --index-file "$(INDEX)"

eval-retrieval: ## Evaluate lexical/graph retrieval noise before and after Jev filtering.
	@set -euo pipefail; \
	cd "$(ROOT_DIR)"; \
	if [[ -z "$(REPO)" || -z "$(ISSUE)" || -z "$(ISSUE_COUNT)" || -z "$(GRAPH)" ]]; then \
		echo "ERROR: REPO, ISSUE, ISSUE_COUNT, and GRAPH are required." >&2; \
		echo 'Use: make eval-retrieval REPO="/path/to/repo" ISSUE="/path/to/issues" ISSUE_COUNT=10 GRAPH="/path/to/graph.sqlite3"' >&2; \
		exit 1; \
	fi; \
	$(LOAD_ENV); \
	args=(--repo "$(REPO)" --issues-dir "$(ISSUE)" --issue-count "$(ISSUE_COUNT)" --graph "$(GRAPH)"); \
	if [[ -n "$(OUTPUT_DIR)" ]]; then args+=(--output-dir "$(OUTPUT_DIR)"); fi; \
	env LANGSMITH_TRACING=false UV_CACHE_DIR=/tmp/sage-retrieval-eval-uv-cache \
		uv run --project "$(AGENT_PROJECT)" --group eval python -m evals.retrieval "$${args[@]}"

run-status: ## Validate and summarize a completed run directory.
	@set -euo pipefail; \
	cd "$(ROOT_DIR)"; \
	if [[ -z "$(RUN_DIR)" ]]; then \
		echo "ERROR: RUN_DIR is required. Copy the run path printed by the solve." >&2; \
		exit 1; \
	fi; \
	run_dir="$(RUN_DIR)"; \
	for artifact in request.json metadata.json issue.md agent-final.json changed-files.json diff.patch; do \
		[[ -f "$$run_dir/$$artifact" ]] || { echo "ERROR: missing run artifact: $$run_dir/$$artifact" >&2; exit 1; }; \
	done; \
	[[ -d "$$run_dir/repo/.git" ]] || { echo "ERROR: candidate Git checkout is missing: $$run_dir/repo" >&2; exit 1; }; \
	echo "Run metadata:"; \
	sed -n '1,160p' "$$run_dir/metadata.json"; \
	echo; \
	echo "Authoritative changed files:"; \
	sed -n '1,200p' "$$run_dir/changed-files.json"; \
	echo; \
	echo "Candidate Git status:"; \
	git -C "$$run_dir/repo" status --short --untracked-files=all; \
	echo; \
	echo "Patch summary:"; \
	git --no-pager -C "$$run_dir/repo" diff --stat --no-ext-diff HEAD --; \
	git --no-pager -C "$$run_dir/repo" diff --check HEAD --; \
	echo "OK: required artifacts exist and 'git diff --check' passed."

run-test: ## Run TEST_COMMAND against a completed candidate inside a fresh sandbox.
	@set -euo pipefail; \
	cd "$(ROOT_DIR)"; \
	if [[ -z "$(RUN_DIR)" ]]; then \
		echo "ERROR: RUN_DIR is required. Copy the run path printed by the solve." >&2; \
		exit 1; \
	fi; \
	run_dir="$(RUN_DIR)"; \
	workspace="$$(cd "$$run_dir/repo" 2>/dev/null && pwd -P)" || { echo "ERROR: run workspace does not exist: $$run_dir/repo" >&2; exit 1; }; \
	$(REQUIRE_DOCKER); \
	$(SANDBOX_CONFIG); \
	docker image inspect "$$image" >/dev/null 2>&1 || { echo "ERROR: sandbox image is missing ($$image)." >&2; exit 1; }; \
	echo "Running in $$image: $(TEST_COMMAND)"; \
	docker run --rm \
		--network none \
		--cpus 2 \
		--memory 4g \
		--pids-limit 256 \
		--cap-drop ALL \
		--security-opt no-new-privileges \
		--env HOME=/tmp \
		--env "SAGE_TEST_COMMAND=$(TEST_COMMAND)" \
		--mount "type=bind,src=$$workspace,dst=/workspace" \
		--workdir /workspace \
		"$$image" \
		bash -lc 'eval "$$SAGE_TEST_COMMAND"'
