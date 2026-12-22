import Link from "next/link";
import type { CSSProperties, ReactNode } from "react";

type Props = {
  href: string;
  children: ReactNode;
  large?: boolean;
  className?: string;
  style?: CSSProperties;
};

/** Navy pill whose glowing cyan dot grows into an arrow on hover. */
export function DotButton({ href, children, large = false, className = "", style }: Props) {
  return (
    <Link href={href} className={`btn${large ? " lg" : ""} ${className}`.trim()} style={style}>
      {children}
      <span className="dot" aria-hidden="true">
        <svg viewBox="0 0 12 12" fill="none">
          <path d="M4.5 2.5 8 6l-3.5 3.5" stroke="#0b1d3a" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </span>
    </Link>
  );
}
