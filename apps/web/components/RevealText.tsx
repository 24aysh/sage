import { Fragment } from "react";

/** One line of text; `[[word]]` marks a highlighted (accent-coloured) run. */
type Props = { lines: string[]; spaceAfterBreak?: boolean };

type Segment = { text: string; hl: boolean };

function segments(line: string): Segment[] {
  return line
    .split(/(\[\[.+?\]\])/)
    .filter(Boolean)
    .map((part) => (part.startsWith("[[") ? { text: part.slice(2, -2), hl: true } : { text: part, hl: false }));
}

/**
 * Renders text as per-character spans for `createReveal`. Words stay in
 * nowrap inline-blocks so a line never breaks inside a word.
 */
export function RevealText({ lines, spaceAfterBreak = false }: Props) {
  return (
    <>
      {lines.map((line, lineIndex) => (
        <Fragment key={lineIndex}>
          {lineIndex > 0 && (
            <>
              <br />
              {spaceAfterBreak && " "}
            </>
          )}
          {segments(line).map((segment, segmentIndex) =>
            segment.text.split(/(\s+)/).map((word, wordIndex) => {
              const key = `${segmentIndex}-${wordIndex}`;
              if (!word) return null;
              if (/^\s+$/.test(word)) return <Fragment key={key}>{word}</Fragment>;
              const content = Array.from(word).map((char, charIndex) => (
                <span key={charIndex} className="c" data-hl={segment.hl ? "1" : undefined} style={{ opacity: 0 }}>
                  {char}
                </span>
              ));
              return (
                <span key={key} className={segment.hl ? "w hl" : "w"}>
                  {content}
                </span>
              );
            }),
          )}
        </Fragment>
      ))}
    </>
  );
}
