/** Public facts the site links to. Keep these in step with README.md. */
export const SAGE_REPOSITORY_URL = "https://github.com/24aysh/sage";

/** Immutable workflow URL documented in README.md; upgrade only after review. */
export const SAGE_WORKFLOW_URL =
  "https://raw.githubusercontent.com/24aysh/sage/e5534e4d5130e1229979ed85b53648d8ac40c4b2/.github/workflows/sage.yml";

/** The Sage leaf, drawn in white inside the brand's periwinkle circle. */
export const SAGE_LEAF_PATH =
  "M16.6 6.4c-5.3.1-9.4 3-9.4 7.5 0 .8.1 1.5.4 2.2.8-3.3 2.9-5.5 6.1-7-2.7 1.8-4.5 4.2-5.3 7.4.6.2 1.2.2 1.8.2 4.4 0 6.8-3.9 6.4-10.3Z";

export const FAVICON_DATA_URI = `data:image/svg+xml,${encodeURIComponent(
  `<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 22 22'><circle cx='11' cy='11' r='11' fill='#5b7cf0'/><path d='${SAGE_LEAF_PATH}' fill='white'/></svg>`,
)}`;

export type NavLink = { label: string; href: string };

export const NAV_LINKS: readonly NavLink[] = [
  { label: "How it works", href: "/get-started#how-it-works" },
  { label: "GitHub setup", href: "/get-started#github" },
  { label: "Local CLI", href: "/get-started#local" },
  { label: "Configuration", href: "/get-started#github-configure" },
];
