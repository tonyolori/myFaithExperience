import Link from "next/link";
import { type Inline, parseInline, parseMarkdown } from "@/lib/content/markdown";

function InlineNodes({ nodes }: { nodes: Inline[] }) {
  return (
    <>
      {nodes.map((node, i) => {
        switch (node.kind) {
          case "text":
            return <span key={i}>{node.text}</span>;
          case "strong":
            return (
              <strong key={i} className="font-semibold text-walnut">
                <InlineNodes nodes={node.children} />
              </strong>
            );
          case "em":
            return (
              <em key={i}>
                <InlineNodes nodes={node.children} />
              </em>
            );
          case "link":
            return node.href.startsWith("/") || node.href.startsWith("#") ? (
              <Link key={i} href={node.href} className="text-amber-ink underline underline-offset-2">
                <InlineNodes nodes={node.children} />
              </Link>
            ) : (
              <a
                key={i}
                href={node.href}
                rel="noopener noreferrer"
                className="text-amber-ink underline underline-offset-2"
              >
                <InlineNodes nodes={node.children} />
              </a>
            );
        }
      })}
    </>
  );
}

function Text({ text }: { text: string }) {
  return <InlineNodes nodes={parseInline(text)} />;
}

/** Sermon-note Markdown, rendered in the house style. Headings carry ids so citations can link into them. */
export default function Markdown({ source }: { source: string }) {
  return (
    <div className="flex flex-col gap-5 text-[17px] leading-[1.75] text-walnut">
      {parseMarkdown(source).map((block, i) => {
        switch (block.kind) {
          case "heading": {
            const Tag = `h${block.level}` as "h2" | "h3" | "h4";
            const size =
              block.level === 2 ? "text-[clamp(23px,3vw,28px)]" : block.level === 3 ? "text-[21px]" : "text-[18px]";
            return (
              <Tag
                key={i}
                id={block.id}
                className={`mt-4 scroll-mt-6 font-serif ${size} leading-snug font-normal text-walnut`}
              >
                <Text text={block.text} />
              </Tag>
            );
          }
          case "paragraph":
            return (
              <p key={i}>
                <Text text={block.text} />
              </p>
            );
          case "list": {
            const Tag = block.ordered ? "ol" : "ul";
            return (
              <Tag key={i} start={block.ordered && block.start !== 1 ? block.start : undefined} className={`flex flex-col gap-2 pl-6 ${block.ordered ? "list-decimal" : "list-disc"} marker:text-amber-ink`}>
                {block.items.map((item, j) => (
                  <li key={j} className="pl-1">
                    <Text text={item} />
                  </li>
                ))}
              </Tag>
            );
          }
          case "quote":
            return (
              <blockquote
                key={i}
                className="rounded-xl bg-amber px-6 py-5 font-serif text-[19px] italic leading-relaxed text-walnut"
              >
                <Text text={block.text} />
              </blockquote>
            );
          case "rule":
            return <hr key={i} className="hairline-t border-parchment" />;
        }
      })}
    </div>
  );
}
