"use client";

import { useEffect, useRef, type CSSProperties } from "react";

import { DotButton } from "@/components/DotButton";
import { Nav } from "@/components/Nav";
import { RevealText } from "@/components/RevealText";
import { bowlTargetsAt, clamp01, startBowl } from "@/lib/bowl";
import { createReveal, LIGHT_REVEAL } from "@/lib/reveal";

import { StackGrid } from "./StackGrid";

const HERO_REVEAL_MS = 1250;
const NAV_CTA_AT = 0.4;

function delay(value: string): CSSProperties {
  return { "--d": value } as CSSProperties;
}

export function Landing() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const h1Ref = useRef<HTMLHeadingElement>(null);
  const stmtRef = useRef<HTMLParagraphElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    const h1 = h1Ref.current;
    const stmt = stmtRef.current;
    const nav = document.getElementById("nav");
    if (!canvas || !h1 || !stmt || !nav) return;

    const heroReveal = createReveal(h1, 0.35, LIGHT_REVEAL);
    const stmtReveal = createReveal(stmt, 0.16, LIGHT_REVEAL);
    heroReveal.paint(0);
    stmtReveal.paint(0);

    const scrollQ = () => window.scrollY / window.innerHeight;

    const onScroll = () => {
      const viewport = window.innerHeight;
      const q = scrollQ();

      const rise = clamp01((q - 0.69) / 0.74);
      stmt.style.transform = `translateY(${0.205 * (1 - rise) ** 2 * viewport}px)`;
      const stmtProgress = clamp01((q - 0.56) / 2.03);
      stmtReveal.paint(stmtProgress);
      nav.classList.toggle("on", stmtProgress > NAV_CTA_AT);
    };

    let introFrame = 0;
    let started = 0;
    const intro = (now: number) => {
      if (!started) started = now;
      const progress = clamp01((now - started) / HERO_REVEAL_MS);
      heroReveal.paint(progress);
      onScroll();
      if (progress < 1) introFrame = requestAnimationFrame(intro);
    };

    let stopBowl: () => void = () => {};
    const readyFrame = requestAnimationFrame(() => {
      document.body.classList.add("ready");
      introFrame = requestAnimationFrame(intro);
      stopBowl = startBowl(canvas, () => bowlTargetsAt(scrollQ()));
    });

    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll);
    onScroll();

    return () => {
      cancelAnimationFrame(readyFrame);
      cancelAnimationFrame(introFrame);
      stopBowl();
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
      document.body.classList.remove("ready");
    };
  }, []);

  return (
    <>
      <div className="atmo" aria-hidden="true">
        <canvas ref={canvasRef} width={96} height={60} />
      </div>

      <Nav />

      <main className="landing">
        <section className="hero" id="hero">
          <h1 id="h1" ref={h1Ref}>
            <RevealText spaceAfterBreak lines={["Meet [[Sage]], your AI teammate", "for GitHub Issues"]} />
          </h1>
          <p className="trust fade-up" style={delay("1.15s")}>
            Sage runs on the tools your repository already trusts
          </p>
          <DotButton href="/get-started" large className="hero-cta fade-up" style={delay("1.3s")}>
            Get started
          </DotButton>
          <StackGrid />
        </section>

        <section className="statement" id="statement">
          <div className="pin">
            <p id="stmt" ref={stmtRef}>
              <RevealText
                spaceAfterBreak
                lines={[
                  "Sage is an AI teammate",
                  "that reads Issues, plans fixes, edits code,",
                  "runs your checks, asks an independent reviewer",
                  "and opens a draft PR you can actually trust",
                ]}
              />
            </p>
          </div>
        </section>
      </main>
    </>
  );
}
