"use client";

import { useMemo, useState, type ReactNode } from "react";

import {
  DEFAULT_CONFIG,
  requiredSecrets,
  secretCommands,
  validateConfig,
  workflowEnvBlock,
  type SageConfigForm,
} from "@/lib/sage-config";
import { SAGE_WORKFLOW_URL } from "@/lib/site";

import { CodeBlock } from "./CodeBlock";
import { ConfigBuilder } from "./ConfigBuilder";

type Step = { id: string; title: string; body: ReactNode };

function steps(form: SageConfigForm, configBlock: ReactNode): Step[] {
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

export function Guide() {
  const [form, setForm] = useState<SageConfigForm>(DEFAULT_CONFIG);
  const errors = useMemo(() => validateConfig(form), [form]);

  const configBlock = (
    <div className="config">
      <ConfigBuilder form={form} errors={errors} onChange={setForm} />
      <div className="config-output">
        {errors.length > 0 ? (
          <p className="config-blocked">Fix the highlighted settings to generate the env block.</p>
        ) : (
          <CodeBlock code={workflowEnvBlock(form)} label=".github/workflows/sage.yml" />
        )}
      </div>
    </div>
  );

  return (
    <section id="github" className="guide" aria-labelledby="setup-heading">
      <div className="guide-head">
        <h2 id="setup-heading">Set up Sage with GitHub Actions</h2>
        <p className="guide-sub">
          Install once per repository. Anyone with write access can then turn an Issue into a draft PR with one comment.
        </p>
      </div>

      <div className="steps">
        {steps(form, configBlock).map((step, index) => {
          const key = `github-${step.id}`;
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
