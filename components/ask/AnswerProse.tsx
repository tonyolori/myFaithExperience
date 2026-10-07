import type { QuestionCitation } from "@/lib/content/questions";

/**
 * The answer, with each `[S1]` turned into a numbered marker that jumps to
 * its source below. Numbers follow first use, so the reader meets 1, 2, 3 in
 * order whatever labels the draft happened to use.
 */
export default function AnswerProse({
  paragraphs,
  citations,
}: {
  paragraphs: string[];
  citations: QuestionCitation[];
}) {
  const byKey = new Map(citations.map((c) => [c.key, c]));
  return (
    <div className="flex flex-col gap-6 font-serif text-[clamp(18px,2.1vw,20px)] leading-[1.75] text-walnut">
      {paragraphs.map((paragraph, i) => (
        <p key={i}>
          {paragraph.split(/(\s*\[S\d+\])/).map((part, j) => {
            const key = /\[(S\d+)\]/.exec(part)?.[1];
            const citation = key ? byKey.get(key) : undefined;
            if (!citation) return <span key={j}>{part}</span>;
            return (
              <sup key={j} className="ml-0.5 font-sans text-[0.62em]">
                <a
                  href={`#source-${citation.number}`}
                  id={`cite-${citation.number}-${i}`}
                  aria-label={`Source ${citation.number}: ${citation.label}`}
                  className="rounded-md bg-amber px-1.5 py-0.5 text-amber-ink no-underline hover:bg-amber-sel"
                >
                  {citation.number}
                </a>
              </sup>
            );
          })}
        </p>
      ))}
    </div>
  );
}
