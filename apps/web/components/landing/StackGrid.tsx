import type { CSSProperties } from "react";

import { INTEGRATIONS } from "@/lib/integrations";

const DELAYS = ["1.25s", "1.32s", "1.39s", "1.46s", "1.42s", "1.49s", "1.56s", "1.63s"];

/** The tools Sage runs on, each with its official mark. */
export function StackGrid() {
  return (
    <ul className="logos" aria-label="Sage runs on">
      {INTEGRATIONS.map((tool, index) => (
        <li key={tool.key} className="cell fade-up" style={{ "--d": DELAYS[index] } as CSSProperties}>
          <span className="mk">
            <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
              <path d={tool.path} />
            </svg>
            <span>{tool.name}</span>
          </span>
        </li>
      ))}
    </ul>
  );
}
