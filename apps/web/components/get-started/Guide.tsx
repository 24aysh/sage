"use client";

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";

import {
  DEFAULT_CONFIG,
  localEnvFile,
  requiredSecrets,
  secretCommands,
  validateConfig,
  workflowEnvBlock,
  type SageConfigForm,
} from "@/lib/sage-config";
import { SAGE_REPOSITORY_URL, SAGE_WORKFLOW_URL } from "@/lib/site";

import { CodeBlock } from "./CodeBlock";
import { ConfigBuilder } from "./ConfigBuilder";

type Path = "github" | "local";

type Step = { id: string; title: string; body: ReactNode };

function stepsFor(path: Path, form: SageConfigForm, configBlock: ReactNode): Step[] {
  if (path === "github") {
    return [
      {
        id: "prerequisites",
        title: "Check the prerequisites",
        body: (
          <>
            <ul className="checklist">
              <li>Write or admin access to the target repository, with GitHub Actions enabled.</li>
              <li>An OpenAI API key for the Solver and a Gemini API key for the Reviewer.</li>
              <li>
                Optional: the <code>gh</code> CLI, authenticated against the repository, to set Secrets from a terminal.
              </li>
            </ul>
            <p>
              The sandbox has no network access. Its baseline image includes Git, Python 3.14, pytest, Node.js 24 and npm;
              projects that need more must point <code>SAGE_SANDBOX_IMAGE</code> at a prepared image.
            </p>
          </>
        ),
      },
      {
        id: "workflow",
        title: "Add the Sage workflow",
        body: (
          <>
            <p>From the root of your repository, download the workflow pinned to an immutable Sage commit:</p>
            <CodeBlock
              code={`mkdir -p .github/workflows\ncurl -fsSL \\\n  ${SAGE_WORKFLOW_URL} \\\n  -o .github/workflows/sage.yml`}
            />
            <p className="note">Upgrade later by replacing the SHA only after reviewing the newer workflow.</p>
          </>
        ),
      },
      {
        id: "configure",
        title: "Tune the configuration",
        body: (
          <>
            <p>
              Adjust the form, then replace the top-level <code>env:</code> block of <code>.github/workflows/sage.yml</code>{" "}
              with the generated one. Every value stays a quoted string, so the typed backend parses it unchanged.
            </p>
            {configBlock}
          </>
        ),
      },
      {
        id: "secrets",
        title: "Add repository Secrets",
        body: (
          <>
            <p>
              Your configuration needs {requiredSecrets(form).length} Secrets. Add them under{" "}
              <em>Settings → Secrets and variables → Actions</em>, or with the GitHub CLI (each command prompts for the
              value, so it never lands in shell history):
            </p>
            <CodeBlock code={secretCommands(form)} />
            <p className="note">
              Never put credential values in the workflow YAML. The Action supplies its own scoped GitHub token.
            </p>
          </>
        ),
      },
      {
        id: "commit",
        title: "Commit to the default branch",
        body: (
          <>
            <p>
              Comment-triggered workflows run from the default branch, so the workflow must be merged there before it
              can respond.
            </p>
            <CodeBlock
              code={`git add .github/workflows/sage.yml\ngit commit -m "ci: install Sage issue solver"\ngit push`}
            />
          </>
        ),
      },
      {
        id: "trigger",
        title: "Ask Sage to solve an Issue",
        body: (
          <>
            <p>Open an Issue that describes the change, then post a comment containing exactly:</p>
            <CodeBlock code="/sage solve" label="issue comment" />
            <p>
              Only users with write or admin permission are accepted. Comments on pull requests, and Issues that already
              have a Sage branch or PR, are ignored. Sage replies with a status comment that it keeps up to date.
            </p>
          </>
        ),
      },
      {
        id: "review",
        title: "Review the draft pull request",
        body: (
          <>
            <p>
              A successful run pushes a creation-only <code>sage/issue-&lt;number&gt;</code> branch and opens a{" "}
              <strong>draft</strong> PR. The diff has passed deterministic verification and an independent review, but
              it still needs your review before merge.
            </p>
            <p>
              If the run stops instead, the status comment and the uploaded run artifacts explain why — for example an
              uncertain review that needs a human decision.
            </p>
          </>
        ),
      },
    ];
  }

  return [
    {
      id: "requirements",
      title: "Install the requirements",
      body: (
        <ul className="checklist">
          <li>Python 3.14 or newer, and uv</li>
          <li>Git</li>
          <li>Docker with a reachable daemon</li>
          <li>OpenAI and Gemini API keys for live solves</li>
        </ul>
      ),
    },
    {
      id: "clone",
      title: "Clone Sage and create a config file",
      body: (
        <>
          <CodeBlock code={`git clone ${SAGE_REPOSITORY_URL}.git\ncd sage\nmake env`} />
          <p className="note">
            <code>make env</code> copies <code>.env.example</code> to <code>.env</code> and never overwrites an existing
            file.
          </p>
        </>
      ),
    },
    {
      id: "configure",
      title: "Fill in .env",
      body: (
        <>
          <p>
            Adjust the form and paste the result into <code>.env</code>, then add your key values. Keep <code>.env</code>{" "}
            out of version control.
          </p>
          {configBlock}
        </>
      ),
    },
    {
      id: "bootstrap",
      title: "Bootstrap and check the setup",
      body: (
        <>
          <p>Install the locked environment, build the sandbox image, then diagnose without making any API calls:</p>
          <CodeBlock code={`make bootstrap\nmake doctor`} />
        </>
      ),
    },
    {
      id: "index",
      title: "Optionally index the target repository",
      body: (
        <>
          <p>A local lexical/graph index gives the Solver Issue-ranked context. It needs no credentials.</p>
          <CodeBlock code={`make retrieval-build REPO=/absolute/path/to/repo`} />
        </>
      ),
    },
    {
      id: "solve",
      title: "Run a solve",
      body: (
        <>
          <p>Write the Issue to a Markdown file, then point Sage at the repository and base revision:</p>
          <CodeBlock
            code={`uv run --env-file .env --project apps/agent sage solve \\\n  --repo /absolute/path/to/repo \\\n  --issue-file /absolute/path/to/issue.md \\\n  --base-ref HEAD`}
          />
          <p className="note">
            Add <code>--index-file /absolute/index/graph.sqlite3</code> to use the index from the previous step. Your
            checkout is never mutated; Sage works in an isolated clone.
          </p>
        </>
      ),
    },
    {
      id: "evidence",
      title: "Read the evidence",
      body: (
        <>
          <p>
            Exit code 0 means a completed non-empty candidate; 2 is another valid outcome and 1 is a failure. Inspect
            the run directory rather than the exit code alone:
          </p>
          <CodeBlock
            code={`make run-status RUN_DIR=/absolute/run-directory\nmake run-test RUN_DIR=/absolute/run-directory \\\n  TEST_COMMAND="python3 -m unittest discover -v"`}
          />
        </>
      ),
    },
  ];
}

/** `#github`, `#local` or a step anchor such as `#github-configure`. */
function pathFromHash(hash: string): Path | null {
  if (hash === "#local" || hash.startsWith("#local-")) return "local";
  if (hash === "#github" || hash.startsWith("#github-")) return "github";
  return null;
}

export function Guide() {
  const [path, setPath] = useState<Path>("github");
  const [form, setForm] = useState<SageConfigForm>(DEFAULT_CONFIG);
  const panelRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const syncHash = () => {
      const fromHash = pathFromHash(window.location.hash);
      if (!fromHash) return;
      setPath(fromHash);
      const anchor = window.location.hash.slice(1);
      // Wait for the selected path's steps to render before scrolling to them.
      requestAnimationFrame(() =>
        (document.getElementById(anchor) ?? panelRef.current)?.scrollIntoView({ block: "start" }),
      );
    };
    syncHash();
    window.addEventListener("hashchange", syncHash);
    return () => window.removeEventListener("hashchange", syncHash);
  }, []);

  const choosePath = (next: Path) => {
    setPath(next);
    window.history.replaceState(null, "", `#${next}`);
  };

  const errors = useMemo(() => validateConfig(form), [form]);

  const configBlock = (
    <div className="config">
      <ConfigBuilder form={form} errors={errors} onChange={setForm} />
      <div className="config-output">
        {errors.length > 0 ? (
          <p className="config-blocked">Fix the highlighted settings to generate the {path === "github" ? "env block" : ".env file"}.</p>
        ) : path === "github" ? (
          <CodeBlock code={workflowEnvBlock(form)} label=".github/workflows/sage.yml" />
        ) : (
          <CodeBlock code={localEnvFile(form)} label=".env" />
        )}
      </div>
    </div>
  );

  const steps = stepsFor(path, form, configBlock);

  return (
    <section className="guide" aria-labelledby="setup-heading">
      <div className="guide-head">
        <h2 id="setup-heading">Choose how you run Sage</h2>
        <div className="path-switch" role="tablist" aria-label="Setup path">
          <button
            type="button"
            role="tab"
            aria-selected={path === "github"}
            className={`pill-tab${path === "github" ? " is-active" : ""}`}
            onClick={() => choosePath("github")}
          >
            GitHub Actions
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={path === "local"}
            className={`pill-tab${path === "local" ? " is-active" : ""}`}
            onClick={() => choosePath("local")}
          >
            Local CLI
          </button>
        </div>
        <p className="guide-sub">
          {path === "github"
            ? "Install once per repository. Anyone with write access can then turn an Issue into a draft PR with one comment."
            : "Run Sage from your machine against any local checkout. You get a candidate diff and run evidence; nothing is published."}
        </p>
      </div>

      <div id={path} ref={panelRef} role="tabpanel" className="steps">
        {steps.map((step, index) => {
          const key = `${path}-${step.id}`;
          return (
            <article key={key} id={key} className="step">
              <div className="step-rail" aria-hidden="true">
                <span className="step-num">{index + 1}</span>
              </div>
              <div className="step-body">
                <header className="step-head">
                  <h3>{step.title}</h3>
                </header>
                <div className="step-content">{step.body}</div>
              </div>
            </article>
          );
        })}
      </div>
    </section>
  );
}
