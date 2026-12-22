import type { Metadata } from "next";

import { Guide } from "@/components/get-started/Guide";
import { Nav } from "@/components/Nav";
import { RestingBowl } from "@/components/RestingBowl";

import "./get-started.css";

export const metadata: Metadata = {
  description: "Configure Sage on your repository with GitHub Actions or run it locally from the CLI.",
};

const PIPELINE = [
  {
    title: "Accept the Issue",
    text: "An exact /sage solve comment, or the local CLI, fixes the Issue and an exact base commit before any model call.",
  },
  {
    title: "Isolate the work",
    text: "The base is cloned into a fresh run directory and a network-disabled Docker sandbox.",
  },
  {
    title: "Plan, then edit",
    text: "The Solver must save a typed plan before any write is allowed, then edits through structured file tools.",
  },
  {
    title: "Verify deterministically",
    text: "Sage derives the diff from Git and runs your configured checks itself; failures start a fresh repair session.",
  },
  {
    title: "Review independently",
    text: "A separate Reviewer model judges the actual diff against every acceptance criterion in the plan.",
  },
  {
    title: "Publish a draft",
    text: "Only a passing, unchanged candidate becomes a creation-only branch and draft PR — or a local diff with evidence.",
  },
];

export default function GetStartedPage() {
  return (
    <>
      <RestingBowl />
      <Nav ctaOpen />

      <main className="gs">
        <section className="gs-intro">
          <p className="gs-kicker">Get started</p>
          <h1>
            Configure <span className="hl">Sage</span> on your repository
          </h1>
          <p className="gs-lede">
            Install the workflow, add two API keys, and comment <code>/sage solve</code> on an Issue. This guide walks
            through each step and generates the configuration for you.
          </p>
        </section>

        <section id="how-it-works" className="pipeline" aria-labelledby="how-heading">
          <h2 id="how-heading">How it works</h2>
          <ol className="pipeline-list">
            {PIPELINE.map((stage, index) => (
              <li key={stage.title} className="pipeline-item">
                <span className="pipeline-num">{String(index + 1).padStart(2, "0")}</span>
                <h3>{stage.title}</h3>
                <p>{stage.text}</p>
              </li>
            ))}
          </ol>
        </section>

        <Guide />
      </main>
    </>
  );
}
