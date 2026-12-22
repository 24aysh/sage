import Link from "next/link";

import { NAV_LINKS, SAGE_LEAF_PATH, SAGE_REPOSITORY_URL } from "@/lib/site";

import { DotButton } from "./DotButton";

/**
 * Floating pill navbar. The CTA starts collapsed; the landing page toggles
 * `#nav.on` from its scroll handler, and other pages render it open.
 */
export function Nav({ ctaOpen = false }: { ctaOpen?: boolean }) {
  return (
    <header className={`nav${ctaOpen ? " on" : ""}`} id="nav">
      <Link href="/" className="brand" aria-label="Sage home">
        <svg width="22" height="22" viewBox="0 0 22 22" aria-hidden="true">
          <circle cx="11" cy="11" r="11" fill="#5b7cf0" />
          <path d={SAGE_LEAF_PATH} fill="#fff" />
        </svg>
        <span>Sage</span>
      </Link>

      <nav className="links" aria-label="Primary">
        {NAV_LINKS.map((link) => (
          <Link key={link.label} href={link.href}>
            {link.label}
          </Link>
        ))}
      </nav>

      <div className="right">
        <a className="login" href={SAGE_REPOSITORY_URL} target="_blank" rel="noreferrer">
          GitHub
        </a>
        <div className="navcta">
          <DotButton href="/get-started">
            <span className="lbl">Get started</span>
          </DotButton>
        </div>
      </div>
    </header>
  );
}
