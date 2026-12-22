"use client";

import { useEffect, useRef } from "react";

import { bowlTargetsAt, startBowl } from "@/lib/bowl";

const REST = bowlTargetsAt(0);

/** The bowl glow at its resting shape, scrolling away with the page top. */
export function RestingBowl() {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    if (!canvasRef.current) return;
    return startBowl(canvasRef.current, () => REST);
  }, []);

  return (
    <div className="atmo atmo--top" aria-hidden="true">
      <canvas ref={canvasRef} width={96} height={60} />
    </div>
  );
}
